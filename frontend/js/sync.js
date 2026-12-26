import { Navigation } from './navigation.js';
import { LIBRIQ, createBook } from './data.js';
import { Storage } from './storage.js';
import { Utils } from './utils.js';
import { LibriqFirebase } from './firebase-client.js';
import { LibriqCloudBackup } from './cloudBackup.js';
import { commitInChunks } from './services/syncUpload.js';
import { MERGED_WRITER, agreedCopy, mergeThree, sameCopy, withQuoteIds } from './services/bookMerge.js';
import { compareTimes } from './services/compareTimes.js';
import { followCleared, keepCleared, mergeBooks, supersededTombstoneIds } from './services/syncMerge.js';
import { STORAGE_KEYS } from './shared/storageKeys.js';
import { syncWords } from './features/settings/settingsView.js';

export const LibriqSyncBeta = (() => {
  const STORAGE_KEY = STORAGE_KEYS.SYNC_BETA_ENABLED;
  const USER_DISABLED_KEY = 'libriq_account_sync_user_disabled';
  const DEBUG_KEY = STORAGE_KEYS.DEBUG_SYNC;
  const TOMBSTONE_MIN_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  const LOCAL_SAVE_FAILED_MESSAGE = 'This device is out of storage. Your books are safe in the cloud.';
  const STATUS = {
    OFF: 'off',
    SYNCING: 'syncing',
    SYNCED: 'synced',
    PAUSED: 'paused',
    UNAVAILABLE: 'unavailable',
    CONFLICT: 'conflict',
    ERROR: 'error',
  };

  let initialized = false;
  let enabled = false;
  let status = STATUS.OFF;
  let message = 'Account sync off';
  let conflictCount = 0;
  let lastSyncedAt = null;
  let listenerUnsub = null;
  let pendingWriteTimer = null;
  let pendingUiTimer = null;
  let pendingSettledBackupTimer = null;
  let applyingRemoteChanges = false;
  let suppressWriteUntil = 0;
  let lastRemoteFingerprint = '';
  let listenerAttached = false;
  let listenerPath = null;
  let currentUid = null;
  let lastSnapshotAt = null;
  let lastWriteAt = null;
  let lastError = null;
  let attachInFlight = false;
  let awaitingInitialSnapshot = false;
  let queuedUploadBeforeInitialSnapshot = false;
  let uploadInFlight = false;
  let uploadAgain = false; // something changed, or asked to upload, while an upload was running
  // A snapshot that arrives while our own upload is in flight is kept here and
  // applied afterwards, instead of being dropped.
  let deferredSnapshot = null;
  let lastAuthUid = null;

  function isUserDisabled() {
    return localStorage.getItem(USER_DISABLED_KEY) === '1';
  }

  function setUserDisabled(nextDisabled) {
    if (nextDisabled) localStorage.setItem(USER_DISABLED_KEY, '1');
    else localStorage.removeItem(USER_DISABLED_KEY);
  }

  function getFirebaseState() {
    return LibriqFirebase.getState();
  }

  function getResolvedUser() {
    return LibriqFirebase.getCurrentUser() || getFirebaseState().user || null;
  }

  function debugEnabled() {
    return localStorage.getItem(DEBUG_KEY) === '1';
  }

  function debugLog(message, details = null) {
    if (!debugEnabled()) return;
    const prefix = '[LibriQ][SyncDebug]';
    if (details !== null && details !== undefined) console.debug(prefix, message, details);
    else console.debug(prefix, message);
  }

  function getDeviceId() {
    return Storage.getDeviceId?.() || localStorage.getItem(STORAGE_KEYS.DEVICE_ID) || 'unknown-device';
  }

  function readTombstones() {
    try {
      const scoped = Storage.getSyncTombstones?.() || {};
      if (Object.keys(scoped).length > 0) return scoped;
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.SYNC_DELETE_TOMBSTONES) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
      debugLog('delete tombstone read failed', { error: err?.message || String(err) });
      return {};
    }
  }

  function writeTombstones(tombstones) {
    Storage.saveSyncTombstones?.(tombstones || {});
  }

  const SYNC_FINGERPRINT_KEY = STORAGE_KEYS.SYNC_FINGERPRINTS;

  function readFingerprints() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SYNC_FINGERPRINT_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeFingerprints(map) {
    try {
      localStorage.setItem(SYNC_FINGERPRINT_KEY, JSON.stringify(map || {}));
    } catch {
      debugLog('fingerprint write failed');
    }
  }

  function bookFingerprint(book) {
    const stable = {
      id: book.id,
      title: book.title,
      author: book.author,
      updatedAt: book.updatedAt,
      deletedAt: book.deletedAt,
      currentPage: book.currentPage,
      status: book.status,
      isFavorite: book.isFavorite,
      notes: book.notes,
      notesUpdatedAt: book.notesUpdatedAt,
    };
    let hash = 0;
    const text = JSON.stringify(stable);
    for (let i = 0; i < text.length; i++) {
      hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
    }
    return String(hash);
  }

  function getTombstoneTimestamp(tombstone) {
    const raw = tombstone?.deletedAt || tombstone?.updatedAt || tombstone?.createdAt || null;
    const time = raw ? new Date(raw).getTime() : NaN;
    return Number.isFinite(time) ? time : null;
  }

  function getTombstoneStats() {
    const tombstones = Object.values(readTombstones()).filter(Boolean);
    let oldest = null;
    tombstones.forEach((tombstone) => {
      const time = getTombstoneTimestamp(tombstone);
      if (time === null) return;
      if (oldest === null || time < oldest) oldest = time;
    });
    return {
      tombstoneCount: tombstones.length,
      oldestTombstoneAt: oldest === null ? null : new Date(oldest).toISOString(),
    };
  }

  function pruneOldLocalTombstones(now = Date.now()) {
    if (applyingRemoteChanges || uploadInFlight || awaitingInitialSnapshot) {
      debugLog('local tombstone cleanup skipped during active sync');
      return { pruned: 0, skipped: true, ...getTombstoneStats() };
    }
    const tombstones = readTombstones();
    let pruned = 0;
    Object.entries(tombstones).forEach(([id, tombstone]) => {
      const time = getTombstoneTimestamp(tombstone);
      if (time === null) return;
      if (now - time < TOMBSTONE_MIN_AGE_MS) return;
      delete tombstones[id];
      pruned += 1;
    });
    if (pruned > 0) {
      writeTombstones(tombstones);
      debugLog('old local tombstones pruned', { pruned });
    }
    return { pruned, skipped: false, ...getTombstoneStats() };
  }

  function recordLocalDelete(id) {
    if (!id) return null;
    const timestamp = new Date().toISOString();
    const tombstones = readTombstones();
    tombstones[id] = {
      id,
      deletedAt: timestamp,
      updatedAt: timestamp,
      deviceId: getDeviceId(),
      sourceDeviceId: getDeviceId(),
      appVersion: LIBRIQ.VERSION,
    };
    writeTombstones(tombstones);
    markPendingSync('delete', id, id);
    debugLog('local delete tombstone recorded', { bookId: id, deletedAt: timestamp });
    return tombstones[id];
  }

  function markPendingSync(reason = 'local-change', bookId = null, deleteId = null) {
    const current = Storage.getSyncMeta?.() || {};
    const pendingBookIds = new Set(Array.isArray(current.pendingBookIds) ? current.pendingBookIds : []);
    const pendingDeleteIds = new Set(Array.isArray(current.pendingDeleteIds) ? current.pendingDeleteIds : []);
    if (bookId) pendingBookIds.add(bookId);
    if (deleteId) pendingDeleteIds.add(deleteId);
    Storage.saveSyncMeta?.({
      ...current,
      pending: true,
      pendingSince: current.pendingSince || new Date().toISOString(),
      pendingReason: reason,
      pendingBookIds: Array.from(pendingBookIds),
      pendingDeleteIds: Array.from(pendingDeleteIds),
      lastError: current.lastError || null,
    });
  }

  function clearPendingSync(successAt = new Date().toISOString()) {
    const current = Storage.getSyncMeta?.() || {};
    Storage.saveSyncMeta?.({
      ...current,
      pending: false,
      pendingSince: null,
      pendingReason: null,
      pendingBookIds: [],
      pendingDeleteIds: [],
      lastSyncSuccessAt: successAt,
      lastError: null,
    });
  }

  function getSyncBooksCollectionSegments(uid) {
    if (!uid) return null;
    return ['users', uid, 'sync', 'v1', 'books'];
  }

  function getSyncBooksCollectionPath(uid) {
    return uid ? `users/${uid}/sync/v1/books` : null;
  }

  function isAccountMode() {
    return Navigation.getCurrentSessionMode?.() !== 'offline' && Navigation.getSessionPreference?.() !== 'offline';
  }

  function isEligible() {
    const firebase = getFirebaseState();
    const user = getResolvedUser();
    const sessionMode = Navigation.getCurrentSessionMode?.() || Navigation.getSessionPreference?.();
    const reasons = [];
    if (!enabled) reasons.push('account sync disabled');
    if (!firebase.available) reasons.push('firebase unavailable');
    if (!firebase.ready) reasons.push('firebase not ready');
    if (!user) reasons.push('no firebase user');
    if (!LibriqFirebase.hasFirestore()) reasons.push('firestore unavailable');
    if (!isAccountMode()) reasons.push(`session mode ${sessionMode}`);
    if (Navigation.currentPage === 'session') reasons.push('session screen');
    if (document.body.classList.contains('session-choice-active')) reasons.push('session choice active');
    const allowed = reasons.length === 0;
    debugLog('eligibility result', {
      allowed,
      reasons,
      rawSessionPref: Navigation.getSessionPreference?.() || null,
      normalizedSessionMode: sessionMode || null,
      uid: user?.uid || null,
      enabled,
    });
    return Boolean(
      enabled &&
      firebase.available &&
      firebase.ready &&
      user &&
      LibriqFirebase.hasFirestore() &&
      isAccountMode() &&
      Navigation.currentPage !== 'session' &&
      !document.body.classList.contains('session-choice-active')
    );
  }

  function emit() {
    window.dispatchEvent(new CustomEvent('libriq:sync-status-changed', { detail: getState() }));
    updateSettingsStatus();
  }

  function updateSettingsStatus() {
    if (Navigation.currentPage !== 'settings') return;
    const statusEl = document.getElementById('syncStatusText');
    const lastSyncedEl = document.getElementById('syncLastSyncedText');
    if (statusEl) statusEl.textContent = syncWords({ enabled, pending: Storage.getSyncMeta?.()?.pending, offline: !isAccountMode() });
    if (lastSyncedEl && lastSyncedAt) lastSyncedEl.textContent = `Last synced: ${Utils.formatDate(lastSyncedAt)}`;
  }

  function setState(nextStatus, nextMessage = message, extra = {}) {
    status = nextStatus;
    message = nextMessage;
    if (typeof extra.conflictCount === 'number') conflictCount = extra.conflictCount;
    if (extra.lastSyncedAt) lastSyncedAt = extra.lastSyncedAt;
    emit();
  }

  function getState() {
    const user = getResolvedUser();
    const syncPath = getSyncBooksCollectionPath(currentUid || user?.uid || null);
    const syncMeta = Storage.getSyncMeta?.() || {};
    return {
      enabled,
      userDisabled: isUserDisabled(),
      status,
      message,
      conflictCount,
      lastSyncedAt,
      listenerAttached,
      listenerPath,
      syncPath,
      deviceId: getDeviceId(),
      lastSnapshotAt,
      lastWriteAt,
      lastError,
      pending: Boolean(syncMeta.pending),
      pendingSince: syncMeta.pendingSince || null,
      pendingReason: syncMeta.pendingReason || null,
      pendingBookIds: Array.isArray(syncMeta.pendingBookIds) ? syncMeta.pendingBookIds : [],
      pendingDeleteIds: Array.isArray(syncMeta.pendingDeleteIds) ? syncMeta.pendingDeleteIds : [],
      lastSyncAttemptAt: syncMeta.lastSyncAttemptAt || null,
      lastSyncSuccessAt: syncMeta.lastSyncSuccessAt || null,
      ...getTombstoneStats(),
    };
  }

  function setEnabled(nextEnabled, options = {}) {
    enabled = Boolean(nextEnabled);
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
    const userInitiated = options.userInitiated !== false;
    if (enabled) setUserDisabled(false);
    else if (userInitiated) setUserDisabled(true);
    debugLog('enabled toggled', { enabled, userDisabled: isUserDisabled(), userInitiated });
    if (!enabled) {
      teardown();
      setState(STATUS.OFF, 'Account sync off');
      return false;
    }
    if (!isAccountMode()) {
      setState(STATUS.PAUSED, 'Sync paused in offline mode');
      return false;
    }
    refresh();
    return true;
  }

  function pauseForOffline() {
    enabled = false;
    localStorage.setItem(STORAGE_KEY, '0');
    teardown();
    setState(STATUS.PAUSED, 'Sync paused in offline mode');
    debugLog('sync paused for offline mode', { userDisabled: isUserDisabled() });
    return false;
  }

  function teardown() {
    attachInFlight = false;
    if (listenerUnsub) {
      listenerUnsub();
      debugLog('sync listener detached', { reason: 'teardown', listenerPath });
    }
    listenerUnsub = null;
    listenerAttached = false;
    listenerPath = null;
    awaitingInitialSnapshot = false;
    currentUid = null;
    if (pendingWriteTimer) clearTimeout(pendingWriteTimer);
    pendingWriteTimer = null;
    if (pendingUiTimer) clearTimeout(pendingUiTimer);
    pendingUiTimer = null;
    if (pendingSettledBackupTimer) clearTimeout(pendingSettledBackupTimer);
    pendingSettledBackupTimer = null;
  }

  function detachForAccountSwitch(reason = 'account-switch') {
    debugLog('sync detach requested', { reason, currentUid, listenerPath });
    teardown();
    setState(enabled ? STATUS.UNAVAILABLE : STATUS.OFF, enabled ? 'Sync waiting for account data' : 'Account sync off');
  }

  function refresh() {
    if (attachInFlight) {
      debugLog('refresh skipped while attach in flight', { listenerPath, currentUid });
      return;
    }
    teardown();
    queuedUploadBeforeInitialSnapshot = false;
    const firebase = getFirebaseState();
    const user = getResolvedUser();
    debugLog('refresh check', {
      enabled,
      uid: user?.uid || null,
      ready: firebase.ready,
      hasUser: Boolean(user),
      sessionMode: Navigation.getCurrentSessionMode?.() || Navigation.getSessionPreference?.(),
      sessionPref: Navigation.getSessionPreference?.(),
      currentPage: Navigation.currentPage,
      attached: listenerAttached,
      rawEnabled: localStorage.getItem(STORAGE_KEY),
    });
    if (!enabled) return setState(STATUS.OFF, 'Account sync off');
    if (!firebase.available || !firebase.ready || !user || !LibriqFirebase.hasFirestore()) {
      lastError = null;
      return setState(STATUS.UNAVAILABLE, 'Sync unavailable');
    }
    if (!isAccountMode()) {
      return setState(STATUS.PAUSED, 'Sync paused in offline mode');
    }
    attachListener(user.uid);
    if (Storage.getSyncMeta?.()?.pending && navigator.onLine !== false) {
      window.setTimeout(() => queueUpload('refresh-pending'), 0);
    }
  }

  function attachListener(uid) {
    const segments = getSyncBooksCollectionSegments(uid);
    const path = getSyncBooksCollectionPath(uid);
    if (!segments || !path) {
      lastError = 'missing uid for sync listener';
      debugLog('listener attach failed', { uid: uid || null, error: lastError });
      setState(STATUS.UNAVAILABLE, 'Sync unavailable');
      return;
    }
    if (listenerAttached && currentUid === uid && listenerUnsub) {
      debugLog('listener already attached', { uid, listenerPath });
      return;
    }
    if (listenerUnsub) {
      listenerUnsub();
      debugLog('sync listener detached', { reason: 'reattach', listenerPath });
    }
    const colRef = LibriqFirebase.collection(LibriqFirebase.getFirestoreClient(), ...segments);
    // No limit: a capped query returns only the oldest books, and the initial
    // snapshot replaces the local library with that subset.
    const q = LibriqFirebase.query(colRef, LibriqFirebase.orderBy('updatedAt', 'asc'));
    listenerPath = path;
    currentUid = uid;
    listenerAttached = true;
    attachInFlight = true;
    awaitingInitialSnapshot = true;
    debugLog('sync listener attach attempt', { uid, listenerPath });
    try {
      listenerUnsub = LibriqFirebase.onSnapshot(q, (snapshot) => {
        const remoteBooks = [];
        snapshot.forEach((docSnap) => remoteBooks.push(docSnap.data()));
        const snapshotFromCache = Boolean(snapshot?.metadata?.fromCache);
        if (applyingRemoteChanges) {
          if (uploadInFlight) deferredSnapshot = { uid, remoteBooks, snapshotFromCache };
          return;
        }
        handleSnapshot(uid, remoteBooks, snapshotFromCache);
      }, (err) => {
        lastError = err?.message || String(err || 'unknown');
        console.warn('[LibriQ][Sync] listener error:', err);
        setState(STATUS.ERROR, 'Sync didn’t work this time. Your books are safe on this device.');
        debugLog('listener error', { uid, listenerPath, error: lastError });
      });
    } catch (err) {
      lastError = err?.message || String(err || 'unknown');
      listenerAttached = false;
      listenerUnsub = null;
      attachInFlight = false;
      debugLog('listener attach failed', { uid, listenerPath, error: lastError });
      setState(STATUS.ERROR, 'Sync isn’t available right now. Your books are safe on this device.');
      return;
    }
    attachInFlight = false;
    debugLog('sync listener attached', { uid, listenerPath });
  }

  function handleSnapshot(uid, remoteBooks, snapshotFromCache) {
        lastSnapshotAt = new Date().toISOString();
        const wasAwaitingInitialSnapshot = awaitingInitialSnapshot;
        const hadQueuedLocalChange = queuedUploadBeforeInitialSnapshot;
        awaitingInitialSnapshot = false;
        debugLog('snapshot received', { listenerPath, changeCount: remoteBooks.length, snapshotAt: lastSnapshotAt, fromCache: snapshotFromCache });
        const fingerprint = JSON.stringify(remoteBooks.map(book => [book.id, book.updatedAt, book.deletedAt, book.deviceId]).sort());
        const hasPendingLocalChanges = Boolean(Storage.getSyncMeta?.()?.pending);
        if (wasAwaitingInitialSnapshot && hadQueuedLocalChange) {
          lastRemoteFingerprint = fingerprint;
          applyRemoteBooks(remoteBooks);
          window.setTimeout(() => queueUpload('initial-snapshot-local-change'), 0);
        } else if (wasAwaitingInitialSnapshot && hasPendingLocalChanges) {
          lastRemoteFingerprint = fingerprint;
          applyRemoteBooks(remoteBooks);
          window.setTimeout(() => queueUpload('initial-snapshot-pending'), 0);
        } else if (wasAwaitingInitialSnapshot) {
          applyInitialSnapshotSafely(uid, remoteBooks, { fromCache: snapshotFromCache });
        } else if (fingerprint !== lastRemoteFingerprint) {
          lastRemoteFingerprint = fingerprint;
          applyRemoteBooks(remoteBooks);
        }
        queuedUploadBeforeInitialSnapshot = false;
  }

  function queueUpload(reason = 'local-change') {
    if (uploadInFlight) uploadAgain = true;
    if (!enabled || applyingRemoteChanges) return;
    const suppressedFor = suppressWriteUntil - Date.now();
    if (suppressedFor > 0) {
      if (pendingWriteTimer) clearTimeout(pendingWriteTimer);
      pendingWriteTimer = setTimeout(() => {
        pendingWriteTimer = null;
        queueUpload(reason);
      }, suppressedFor + 50);
      debugLog('sync write deferred during suppression window', { reason, suppressedFor });
      return;
    }
    if (awaitingInitialSnapshot) {
      queuedUploadBeforeInitialSnapshot = true;
      debugLog('sync write deferred until initial snapshot', { reason });
      return;
    }
    if (!isEligible()) {
      setState(Navigation.getSessionPreference?.() === 'offline' ? STATUS.PAUSED : STATUS.UNAVAILABLE,
        Navigation.getSessionPreference?.() === 'offline' ? 'Sync paused in offline mode' : 'Sync unavailable');
      return;
    }
    if (pendingWriteTimer) clearTimeout(pendingWriteTimer);
    pendingWriteTimer = setTimeout(() => {
      pendingWriteTimer = null;
      Storage.saveSyncMeta?.({
        ...(Storage.getSyncMeta?.() || {}),
        lastSyncAttemptAt: new Date().toISOString(),
      });
      debugLog('sync write started', { reason, enabled, listenerPath });
      uploadLocalBooks(reason);
    }, 900);
    debugLog('sync write queued', { reason });
  }

  function scheduleUiRefresh() {
    if (pendingUiTimer) clearTimeout(pendingUiTimer);
    pendingUiTimer = setTimeout(() => {
      pendingUiTimer = null;
      updateSettingsStatus();
      const page = Navigation.currentPage;
      if (page && page !== 'session') {
        Navigation.updateBadges?.();
        if (['dashboard', 'library', 'reading', 'wishlist', 'finished', 'favorites'].includes(page)) {
          Navigation.renderCurrentPage?.();
        } else if (page === 'settings') {
          Navigation.renderCurrentPage?.();
        }
      }
    }, 300);
  }

  function scheduleSettledBackup() {
    if (!LibriqCloudBackup.runBackup) return;
    if (!enabled || !listenerAttached) return;
    if (applyingRemoteChanges) return;
    if (pendingSettledBackupTimer) clearTimeout(pendingSettledBackupTimer);
    LibriqCloudBackup.suppressAutoBackupFor(5000);
    pendingSettledBackupTimer = window.setTimeout(() => {
      pendingSettledBackupTimer = null;
      if (!enabled || !listenerAttached || applyingRemoteChanges) return;
      if (![STATUS.SYNCED, STATUS.CONFLICT].includes(status)) return;
      LibriqCloudBackup.runBackup('sync-settled', true);
      debugLog('settled backup started');
    }, 4500);
  }

  function normalizeBookForSync(book) {
    if (!book || typeof book !== 'object') return null;
    const cover = book.cover ?? book.coverUrl ?? book.imageLinks ?? null;
    const currentPage = book.currentPage ?? 0;
    const pageCount = book.pageCount ?? book.pages ?? 0;
    const sourceIds = _normalizeSourceIds(book.sourceIds);
    const identifiers = _normalizeIdentifiers(book.identifiers);
    const readableSourceLinks = _normalizeStringArray(book.readableSourceLinks);
    const downloadLinks = _normalizeObject(book.downloadLinks);
    return {
      id: book.id,
      title: book.title || '',
      author: book.author || '',
      cover,
      coverUrl: cover,
      imageLinks: book.imageLinks ?? null,
      isbn: book.isbn || null,
      isbns: _normalizeStringArray(book.isbns),
      identifiers: identifiers.length ? identifiers : (Array.isArray(book.industryIdentifiers) ? book.industryIdentifiers : []),
      source: book.source || 'api',
      sources: _normalizeStringArray(book.sources),
      sourceBadges: _normalizeStringArray(book.sourceBadges),
      sourceIds,
      status: book.status || LIBRIQ.STATUS.WISHLIST,
      currentPage,
      pages: pageCount,
      pageCount,
      description: _normalizeStringValue(book.description),
      genres: _normalizeStringArray(book.genres),
      subjects: _normalizeStringArray(book.subjects),
      subjectPeople: _normalizeStringArray(book.subjectPeople),
      subjectPlaces: _normalizeStringArray(book.subjectPlaces),
      subjectTimes: _normalizeStringArray(book.subjectTimes),
      language: _normalizeStringValue(book.language, null),
      publisher: _normalizeStringValue(book.publisher, null),
      publishYear: _normalizeNumberOrNull(book.publishYear),
      firstPublishYear: _normalizeNumberOrNull(book.firstPublishYear),
      editionCount: _normalizeNumberOrNull(book.editionCount),
      coverId: _normalizeStringValue(book.coverId, null),
      rating: book.rating ?? null,
      review: typeof book.review === 'string' ? book.review : null,
      isFavorite: Boolean(book.isFavorite),
      shelves: Array.isArray(book.shelves) ? book.shelves : [],
      tags: Array.isArray(book.tags) ? book.tags : [],
      notes: typeof book.notes === 'string' ? book.notes : '',
      notesUpdatedAt: book.notesUpdatedAt || null,
      quotes: withQuoteIds(book.quotes),
      createdAt: book.createdAt || book.dateAdded || null,
      dateAdded: book.dateAdded || book.createdAt || null,
      dateStarted: book.dateStarted || null,
      dateFinished: book.dateFinished || null,
      updatedAt: book.updatedAt || book.createdAt || book.dateAdded || null,
      deletedAt: book.deletedAt ?? null,
      googleBooksId: _normalizeStringValue(book.googleBooksId, null),
      openLibraryId: _normalizeStringValue(book.openLibraryId, null),
      openLibraryWorkKey: _normalizeStringValue(book.openLibraryWorkKey, null),
      openLibraryEditionKey: _normalizeStringValue(book.openLibraryEditionKey, null),
      openLibraryAuthorKeys: _normalizeStringArray(book.openLibraryAuthorKeys),
      gutendexId: _normalizeStringValue(book.gutendexId, null),
      gutenbergId: _normalizeStringValue(book.gutenbergId, null),
      internetArchiveId: _normalizeStringValue(book.internetArchiveId, null),
      internetArchiveIds: _normalizeStringArray(book.internetArchiveIds),
      archiveUrl: _normalizeStringValue(book.archiveUrl, null),
      readableSourceLinks,
      downloadLinks,
      deviceId: getDeviceId(),
      sourceDeviceId: getDeviceId(),
      appVersion: LIBRIQ.VERSION + MERGED_WRITER,
    };
  }

  function _normalizeStringValue(value, fallback = '') {
    const text = String(value ?? '').trim();
    if (text) return text;
    return fallback;
  }

  function _normalizeNumberOrNull(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function _normalizeStringArray(value) {
    return Array.isArray(value)
      ? value.map(item => String(item || '').trim()).filter(Boolean)
      : [];
  }

  function _normalizeIdentifiers(value) {
    if (!Array.isArray(value)) return [];
    return value
      .map(item => {
        if (!item || typeof item !== 'object') return null;
        const identifier = String(item.identifier ?? item.value ?? item.id ?? '').trim();
        if (!identifier) return null;
        const type = String(item.type ?? item.source ?? 'UNKNOWN').trim() || 'UNKNOWN';
        return {
          type,
          identifier,
        };
      })
      .filter(Boolean);
  }

  function _normalizeSourceIds(value) {
    if (!value) return {};
    if (Array.isArray(value)) {
      return value.reduce((acc, item) => {
        if (!item || typeof item !== 'object') return acc;
        const source = String(item.source || '').trim();
        const id = String(item.id || '').trim();
        if (source && id) acc[source] = id;
        return acc;
      }, {});
    }
    if (typeof value === 'object') {
      return Object.entries(value).reduce((acc, [source, id]) => {
        const key = String(source || '').trim();
        const nextId = String(id || '').trim();
        if (key && nextId) acc[key] = nextId;
        return acc;
      }, {});
    }
    return {};
  }

  function _normalizeObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  }

  async function uploadLocalBooks(reason = 'local-change') {
    const user = getResolvedUser();
    if (!enabled || !user || !LibriqFirebase.hasFirestore()) return;
    if (currentUid && currentUid !== user.uid) {
      debugLog('sync write blocked for stale uid', { currentUid, authUid: user.uid, reason });
      return;
    }
    if (Storage.getActiveAccountUid?.() !== user.uid) {
      debugLog('sync write blocked for cache owner mismatch', { cacheUid: Storage.getActiveAccountUid?.() || null, authUid: user.uid, reason });
      return;
    }
    if (uploadInFlight) {
      uploadAgain = true;
      return;
    }
    if (navigator.onLine === false) {
      setState(STATUS.PAUSED, 'Saved on this device. It syncs when you’re back online.');
      return;
    }
    uploadAgain = false;
    const localBooks = Storage.getBooks();
    const books = localBooks.map(normalizeBookForSync).filter(Boolean);
    let tombstones = Object.values(readTombstones()).filter(Boolean);
    // A book restored after a delete (undo, or added back) outranks its
    // tombstone; drop it so this upload doesn't delete the book again.
    const superseded = supersededTombstoneIds(books, tombstones);
    if (superseded.length) {
      const kept = readTombstones();
      superseded.forEach(id => { delete kept[id]; });
      writeTombstones(kept);
      tombstones = tombstones.filter(tombstone => !superseded.includes(tombstone.id));
      debugLog('superseded tombstones dropped', { ids: superseded });
    }
    setState(STATUS.SYNCING, 'Syncing...');
    try {
      uploadInFlight = true;
      applyingRemoteChanges = true;
      const db = LibriqFirebase.getFirestoreClient();
      // Diff-based writes: only upload books/tombstones whose fingerprint changed,
      // avoiding unbounded re-writes of unchanged data on every sync tick.
      const fingerprints = readFingerprints();
      const userFingerprints = fingerprints[user.uid] || {};
      const nextUserFingerprints = { ...userFingerprints };
      const agreed = Storage.getSyncAgreed();
      const writes = [];
      const deleteWrites = [];
      for (const book of books) {
        const fp = bookFingerprint(book);
        if (userFingerprints[book.id] === fp) continue;
        if (agreed[book.id] && sameCopy(agreed[book.id], agreedCopy(_cloudShape(book)))) continue; // as the cloud has it
        writes.push({ id: book.id, data: book, fp });
      }
      for (const tombstone of tombstones) {
        const fp = bookFingerprint(tombstone);
        if (userFingerprints[tombstone.id] === fp) continue;
        deleteWrites.push({ id: tombstone.id, data: tombstone, fp });
      }
      if (writes.length || deleteWrites.length) {
        // One transaction per chunk, in order. It reads the cloud's copies first and combines
        // them with ours, and unlike a batch it is never kept and sent later, stale, once the
        // connection returns. Fingerprints are saved after each chunk, so a failure only
        // retries what didn't land.
        await commitInChunks([...writes, ...deleteWrites], {
          commitChunk: async (items) => {
            await LibriqFirebase.runTransaction(db, async (transaction) => {
              const refs = items.map(item => LibriqFirebase.doc(db, ...getSyncBooksCollectionSegments(user.uid), item.id));
              const snapshots = await Promise.all(refs.map(ref => transaction.get(ref)));
              items.forEach((item, i) => {
                item.sent = _resolveWrite(item.data, snapshots[i].data() || null, agreed[item.id]);
                if (item.sent.write) transaction.set(refs[i], item.sent.book);
              });
            });
          },
          onCommitted: (items) => {
            _keepSent(items);
            items.forEach(item => { nextUserFingerprints[item.id] = item.fp; });
            fingerprints[user.uid] = nextUserFingerprints;
            writeFingerprints(fingerprints);
          },
        });
      } else {
        debugLog('sync write skipped: no changed books or tombstones', { reason });
      }
      lastWriteAt = new Date().toISOString();
      lastSyncedAt = new Date().toISOString();
      setState(STATUS.SYNCED, 'Waiting for changes', { lastSyncedAt });
      debugLog('sync write success', { reason, written: writes.length, deleted: deleteWrites.length, lastWriteAt });
      Storage.saveCloudBackupMeta?.({ syncReady: true });
      if (!uploadAgain) clearPendingSync(lastSyncedAt); // else what changed meanwhile is still unsent
      scheduleSettledBackup();
      applyingRemoteChanges = false;
      uploadInFlight = false;
      pruneOldLocalTombstones();
    } catch (err) {
      lastError = err?.message || String(err || 'unknown');
      Storage.saveSyncMeta?.({
        ...(Storage.getSyncMeta?.() || {}),
        pending: true,
        lastError,
        lastSyncAttemptAt: new Date().toISOString(),
      });
      console.warn('[LibriQ][Sync] upload failed:', err);
      debugLog('sync write failure', { reason, error: lastError });
      setState(STATUS.ERROR, 'Saved on this device. It syncs when you’re back online.');
    } finally {
      applyingRemoteChanges = false;
      uploadInFlight = false;
      if (deferredSnapshot) {
        const { uid: snapshotUid, remoteBooks, snapshotFromCache } = deferredSnapshot;
        deferredSnapshot = null;
        if (snapshotUid === currentUid) handleSnapshot(snapshotUid, remoteBooks, snapshotFromCache);
      }
      if (uploadAgain) {
        uploadAgain = false;
        queueUpload('changed-during-upload');
      }
    }
  }

  // A book as it reads back from the cloud, so both sides are compared in one shape.
  function _cloudShape(book) {
    return { ...normalizeBookForSync(_toLocalBook(book)), createdAt: book.createdAt || null, dateAdded: book.dateAdded || null, updatedAt: book.updatedAt || null, appVersion: book.appVersion };
  }

  // Our copy and the cloud's, compared with the one they last agreed on. Null without one.
  function _combine(local, remote, agreed) {
    const mine = _cloudShape(normalizeBookForSync(local));
    const result = mergeThree(mine, _cloudShape(remote), agreed);
    if (!result?.changed) return result;
    const book = { ...local, ..._toLocalBook(result.book) };
    // These two live on this device only.
    if (result.book.description === mine.description) book.shortDescription = local.shortDescription;
    if (book.description) delete book.descriptionCleared;
    else if (mine.description) book.descriptionCleared = true;
    return { ...result, book };
  }

  // What to write for a changed book or a delete, given the cloud's copy of it right now.
  function _resolveWrite(data, remote, agreed) {
    const cloud = remote && !remote.deletedAt ? _cloudShape(remote) : null;
    if (data.deletedAt) {
      // Edited elsewhere after it was deleted here: the edit stays.
      const editedSince = cloud && compareTimes(cloud.updatedAt, data.deletedAt) > 0 && !(agreed && sameCopy(agreed, agreedCopy(cloud)));
      return { write: !editedSince, book: data };
    }
    if (!cloud) return { write: !(remote && compareTimes(remote.deletedAt, data.updatedAt) >= 0), book: data };
    const result = mergeThree(_cloudShape(data), cloud, agreed);
    if (result) return { write: result.upload, book: { ...data, ...result.book, deviceId: data.deviceId, sourceDeviceId: data.sourceDeviceId, appVersion: data.appVersion } };
    if (compareTimes(remote.updatedAt, data.updatedAt) <= 0) return { write: true, book: data };
    const merged = normalizeBookForSync(followCleared(_mergeRemoteIntoLocal(data, remote), data, remote, { unsent: true }));
    return { write: true, book: { ...merged, updatedAt: new Date(new Date(remote.updatedAt).getTime() + 1).toISOString() } };
  }

  // After a write: this device takes what the cloud now has, keeping edits made meanwhile.
  function _keepSent(items) {
    const agreed = Storage.getSyncAgreed();
    const books = Storage.getBooks();
    let changed = false;
    items.forEach(({ id, data, sent }) => {
      if (data.deletedAt || !sent) {
        if (sent?.write) delete agreed[id];
        return;
      }
      const at = books.findIndex(book => book.id === id);
      if (at !== -1) {
        const result = _combine(books[at], sent.book, agreedCopy(_cloudShape(data)));
        if (result?.changed) {
          books[at] = result.book;
          changed = true;
        }
      }
      if (sent.write || !sent.book.deletedAt) agreed[id] = agreedCopy(_cloudShape(sent.book));
    });
    if (changed) {
      const saved = Storage.saveBooks(books);
      if (!saved) throw new Error(LOCAL_SAVE_FAILED_MESSAGE);
      scheduleUiRefresh();
    }
    Storage.saveSyncAgreed(agreed);
  }

  // The cloud's copies are now taken in here, so they are what both sides agree on.
  function _agreeWith(remoteBooks) {
    const agreed = Storage.getSyncAgreed();
    remoteBooks.forEach(book => {
      if (!book?.id) return;
      if (book.deletedAt) delete agreed[book.id];
      else agreed[book.id] = agreedCopy(_cloudShape(book));
    });
    Storage.saveSyncAgreed(agreed);
  }

  function applyRemoteBooks(remoteBooks) {
    const localBooks = Storage.getBooks();
    const unsentIds = new Set(Storage.getSyncMeta?.()?.pendingBookIds || []);
    const agreed = Storage.getSyncAgreed();
    const tombstones = readTombstones();
    const result = mergeBooks({
      localBooks,
      remoteBooks,
      fingerprint: bookFingerprint,
      normalize: normalizeBookForSync,
      mergeOne: (local, remote) => followCleared(_mergeRemoteIntoLocal(local, remote), local, remote, { unsent: unsentIds.has(local.id) }),
      toLocal: _toLocalBook,
      combine: (local, remote) => _combine(local, remote, agreed[local.id]),
      deletedHere: remote => {
        const deletedAt = tombstones[remote.id]?.deletedAt;
        return Boolean(deletedAt) && (compareTimes(deletedAt, remote.updatedAt) >= 0 || (agreed[remote.id] && sameCopy(agreed[remote.id], agreedCopy(_cloudShape(remote)))));
      },
    });
    result.log.forEach(([message, detail]) => debugLog(message, detail));
    if (result.uploadNeeded) queueUpload('local-newer');
    const { changed, conflicts, books: nextBooks } = result;
    if (!changed) {
      _agreeWith(remoteBooks);
      if (conflicts > 0) setState(STATUS.CONFLICT, 'Some books were different on another device. This device’s version stayed.', { conflictCount: conflicts });
      return;
    }

    applyingRemoteChanges = true;
    suppressWriteUntil = Date.now() + 1500;
    const saved = Storage.saveBooks(nextBooks);
    if (saved) Storage.saveCloudBackupMeta?.({ syncReady: true });
    applyingRemoteChanges = false;
    if (!saved) {
      setState(STATUS.ERROR, LOCAL_SAVE_FAILED_MESSAGE);
      debugLog('remote changes not saved locally', { count: nextBooks.length });
      return;
    }
    _agreeWith(remoteBooks);
    setState(conflicts > 0 ? STATUS.CONFLICT : STATUS.SYNCED, conflicts > 0 ? 'Some books were different on another device. This device’s version stayed.' : 'Waiting for changes', {
      conflictCount: conflicts,
      lastSyncedAt: new Date().toISOString(),
    });
    debugLog('ui refresh scheduled after remote change', { page: Navigation.currentPage });
    scheduleUiRefresh();
  }

  function applyInitialRemoteBooks(uid, remoteBooks) {
    if (!uid || Storage.getActiveAccountUid?.() !== uid) {
      debugLog('initial snapshot ignored for stale uid', { snapshotUid: uid, cacheUid: Storage.getActiveAccountUid?.() || null });
      return;
    }
    lastRemoteFingerprint = JSON.stringify(remoteBooks.map(book => [book.id, book.updatedAt, book.deletedAt, book.deviceId]).sort());
    const activeRemoteBooks = keepCleared((Array.isArray(remoteBooks) ? remoteBooks : [])
      .filter(book => book?.id && !book.deletedAt)
      .map(_toLocalBook), Storage.getBooks());
    applyingRemoteChanges = true;
    suppressWriteUntil = Date.now() + 2000;
    const saved = Storage.saveBooks(activeRemoteBooks);
    if (saved) Storage.saveCloudBackupMeta?.({ syncReady: true });
    applyingRemoteChanges = false;
    if (!saved) {
      setState(STATUS.ERROR, LOCAL_SAVE_FAILED_MESSAGE);
      debugLog('initial remote snapshot not saved locally', { uid, count: activeRemoteBooks.length });
      return;
    }
    _agreeWith(remoteBooks);
    setState(STATUS.SYNCED, activeRemoteBooks.length ? 'Waiting for changes' : 'No synced books yet', {
      conflictCount: 0,
      lastSyncedAt: new Date().toISOString(),
    });
    debugLog('initial remote snapshot applied', { uid, count: activeRemoteBooks.length });
    scheduleUiRefresh();
  }

  function applyInitialSnapshotSafely(uid, remoteBooks, options = {}) {
    const fromCache = Boolean(options?.fromCache);
    const localBooks = Storage.getBooks();
    const hasLocalBooks = Array.isArray(localBooks) && localBooks.length > 0;
    const hasRemoteBooks = Array.isArray(remoteBooks) && remoteBooks.length > 0;
    if (fromCache && !hasRemoteBooks && hasLocalBooks) {
      debugLog('initial empty cache snapshot ignored to preserve local books', {
        uid,
        localCount: localBooks.length,
        remoteCount: remoteBooks.length,
      });
      lastRemoteFingerprint = JSON.stringify(localBooks.map(book => [book.id, book.updatedAt, book.deletedAt, book.deviceId]).sort());
      setState(STATUS.PAUSED, 'Saved on this device. It syncs when you’re back online.');
      scheduleUiRefresh();
      return;
    }
    applyInitialRemoteBooks(uid, remoteBooks);
  }

  function _toLocalBook(remote) {
    return createBook({
      ...remote,
      quotes: withQuoteIds(remote.quotes),
      coverUrl: remote.cover || remote.coverUrl || null,
      pageCount: remote.pages ?? remote.pageCount ?? 0,
      currentPage: remote.currentPage ?? 0,
      updatedAt: remote.updatedAt || remote.createdAt || new Date().toISOString(),
      createdAt: remote.createdAt || remote.updatedAt || new Date().toISOString(),
      deletedAt: remote.deletedAt ?? null,
    });
  }

  function _mergeOptionalField(localValue, remoteValue, options = {}) {
    const mode = options.mode || 'scalar';
    if (mode === 'array') {
      return Array.isArray(remoteValue) && remoteValue.length > 0
        ? remoteValue
        : (Array.isArray(localValue) ? localValue : []);
    }
    if (mode === 'object') {
      return remoteValue && typeof remoteValue === 'object' && !Array.isArray(remoteValue) && Object.keys(remoteValue).length > 0
        ? remoteValue
        : (localValue && typeof localValue === 'object' && !Array.isArray(localValue) ? localValue : {});
    }
    if (mode === 'number') {
      return Number.isFinite(Number(remoteValue)) ? Number(remoteValue) : (Number.isFinite(Number(localValue)) ? Number(localValue) : null);
    }
    if (mode === 'string') {
      const remoteText = String(remoteValue ?? '').trim();
      if (remoteText) return remoteText;
      const localText = String(localValue ?? '').trim();
      return localText || null;
    }
    if (mode === 'boolean') {
      return typeof remoteValue === 'boolean' ? remoteValue : Boolean(localValue);
    }
    return remoteValue ?? localValue ?? null;
  }

  function _mergeRemoteIntoLocal(local, remote) {
    const remoteSourceIds = _normalizeSourceIds(remote.sourceIds);
    const localSourceIds = _normalizeSourceIds(local.sourceIds);
    const mergedSourceIds = Object.keys(remoteSourceIds).length > 0 ? remoteSourceIds : localSourceIds;
    return createBook({
      ...local,
      ...remote,
      coverUrl: remote.cover || remote.coverUrl || local.coverUrl || null,
      pageCount: remote.pages ?? remote.pageCount ?? local.pageCount ?? 0,
      currentPage: remote.currentPage ?? local.currentPage ?? 0,
      isFavorite: _mergeOptionalField(local.isFavorite, remote.isFavorite, { mode: 'boolean' }),
      rating: _mergeOptionalField(local.rating, remote.rating, { mode: 'number' }),
      review: _mergeOptionalField(local.review, remote.review, { mode: 'string' }),
      description: _mergeOptionalField(local.description, remote.description, { mode: 'string' }),
      genres: _mergeOptionalField(local.genres, remote.genres, { mode: 'array' }),
      subjects: _mergeOptionalField(local.subjects, remote.subjects, { mode: 'array' }),
      subjectPeople: _mergeOptionalField(local.subjectPeople, remote.subjectPeople, { mode: 'array' }),
      subjectPlaces: _mergeOptionalField(local.subjectPlaces, remote.subjectPlaces, { mode: 'array' }),
      subjectTimes: _mergeOptionalField(local.subjectTimes, remote.subjectTimes, { mode: 'array' }),
      language: _mergeOptionalField(local.language, remote.language, { mode: 'string' }),
      publisher: _mergeOptionalField(local.publisher, remote.publisher, { mode: 'string' }),
      publishYear: _mergeOptionalField(local.publishYear, remote.publishYear, { mode: 'number' }),
      firstPublishYear: _mergeOptionalField(local.firstPublishYear, remote.firstPublishYear, { mode: 'number' }),
      editionCount: _mergeOptionalField(local.editionCount, remote.editionCount, { mode: 'number' }),
      coverId: _mergeOptionalField(local.coverId, remote.coverId, { mode: 'string' }),
      notes: _mergeOptionalField(local.notes, remote.notes, { mode: 'string' }) || '',
      notesUpdatedAt: _mergeOptionalField(local.notesUpdatedAt, remote.notesUpdatedAt, { mode: 'string' }),
      quotes: Array.isArray(remote.quotes) && remote.quotes.length > 0 ? remote.quotes : (Array.isArray(local.quotes) ? local.quotes : []),
      updatedAt: remote.updatedAt || local.updatedAt || new Date().toISOString(),
      createdAt: remote.createdAt || local.createdAt || new Date().toISOString(),
      deletedAt: remote.deletedAt ?? local.deletedAt ?? null,
      dateAdded: _mergeOptionalField(local.dateAdded, remote.dateAdded, { mode: 'string' }),
      dateStarted: _mergeOptionalField(local.dateStarted, remote.dateStarted, { mode: 'string' }),
      dateFinished: _mergeOptionalField(local.dateFinished, remote.dateFinished, { mode: 'string' }),
      source: _mergeOptionalField(local.source, remote.source, { mode: 'string' }) || 'api',
      sources: _mergeOptionalField(local.sources, remote.sources, { mode: 'array' }),
      sourceBadges: _mergeOptionalField(local.sourceBadges, remote.sourceBadges, { mode: 'array' }),
      sourceIds: mergedSourceIds,
      identifiers: _mergeOptionalField(local.identifiers, remote.identifiers, { mode: 'array' }),
      isbns: _mergeOptionalField(local.isbns, remote.isbns, { mode: 'array' }),
      googleBooksId: _mergeOptionalField(local.googleBooksId, remote.googleBooksId, { mode: 'string' }),
      openLibraryId: _mergeOptionalField(local.openLibraryId, remote.openLibraryId, { mode: 'string' }),
      openLibraryWorkKey: _mergeOptionalField(local.openLibraryWorkKey, remote.openLibraryWorkKey, { mode: 'string' }),
      openLibraryEditionKey: _mergeOptionalField(local.openLibraryEditionKey, remote.openLibraryEditionKey, { mode: 'string' }),
      openLibraryAuthorKeys: _mergeOptionalField(local.openLibraryAuthorKeys, remote.openLibraryAuthorKeys, { mode: 'array' }),
      gutendexId: _mergeOptionalField(local.gutendexId, remote.gutendexId, { mode: 'string' }),
      gutenbergId: _mergeOptionalField(local.gutenbergId, remote.gutenbergId, { mode: 'string' }),
      internetArchiveId: _mergeOptionalField(local.internetArchiveId, remote.internetArchiveId, { mode: 'string' }),
      internetArchiveIds: _mergeOptionalField(local.internetArchiveIds, remote.internetArchiveIds, { mode: 'array' }),
      archiveUrl: _mergeOptionalField(local.archiveUrl, remote.archiveUrl, { mode: 'string' }),
      readableSourceLinks: _mergeOptionalField(local.readableSourceLinks, remote.readableSourceLinks, { mode: 'array' }),
      downloadLinks: _mergeOptionalField(local.downloadLinks, remote.downloadLinks, { mode: 'object' }),
    });
  }

  function onLocalChange() {
    if (!enabled) return;
    const detail = arguments?.[0]?.detail || null;
    const book = detail && typeof detail === 'object' ? detail : null;
    if (detail?.id && !book?.title && arguments?.[0]?.type === 'libriq:book:removed') {
      recordLocalDelete(detail.id);
    }
    if (book?.id) {
      markPendingSync(detail?.id && !book?.title ? 'delete' : 'local-change', book.id, detail?.id && !book?.title ? detail.id : null);
    }
    if (book?.id && typeof book.isFavorite === 'boolean') {
      debugLog('favorite local change detected', { bookId: book.id, isFavorite: book.isFavorite, updatedAt: book.updatedAt || null });
    } else {
      debugLog('local book change detected', { page: Navigation.currentPage, sessionMode: Navigation.getCurrentSessionMode?.() || Navigation.getSessionPreference?.() });
    }
    if (!isEligible()) {
      const offline = Navigation.getSessionPreference?.() === 'offline';
      setState(offline ? STATUS.PAUSED : STATUS.UNAVAILABLE,
        offline ? 'Offline mode: sync paused' : 'Saved on this device. It syncs when you’re back online.');
      return;
    }
    queueUpload('local-change');
  }

  function enableWithPrompt() {
    return setEnabled(true);
  }

  function maybeAutoEnable(reason = 'account-mode') {
    if (!isAccountMode()) {
      if (enabled) refresh();
      return false;
    }
    const firebase = getFirebaseState();
    const user = getResolvedUser();
    if (isUserDisabled()) {
      if (enabled) setEnabled(false, { userInitiated: false });
      debugLog('account sync auto-enable skipped by user preference', { reason, uid: user?.uid || null });
      return false;
    }
    if (!firebase.available || !firebase.ready || !user || !LibriqFirebase.hasFirestore()) {
      if (enabled) refresh();
      return false;
    }
    if (!enabled) {
      debugLog('account sync auto-enabled', { reason, uid: user.uid });
      return setEnabled(true);
    }
    refresh();
    return true;
  }

  function handleAuthChanged() {
    const nextUid = getResolvedUser()?.uid || null;
    if (lastAuthUid !== nextUid) {
      detachForAccountSwitch('auth-uid-changed');
      lastAuthUid = nextUid;
    }
    maybeAutoEnable('auth-changed');
  }

  function handlePageChanged(event) {
    if (event?.detail?.page === 'session') return;
    scheduleUiRefresh();
  }

  function handleOnline() {
    refresh();
    if (Storage.getSyncMeta?.()?.pending) {
      queueUpload('reconnect');
      window.setTimeout(() => {
        if (Storage.getSyncMeta?.()?.pending && isEligible() && navigator.onLine !== false) {
          uploadLocalBooks('reconnect-fallback');
        }
      }, 750);
    }
  }

  function handleOffline() {
    setState(STATUS.PAUSED, 'Sync paused in offline mode');
  }

  function init() {
    if (initialized) return;
    initialized = true;
    enabled = localStorage.getItem(STORAGE_KEY) === '1';
    lastAuthUid = getResolvedUser()?.uid || null;

    window.addEventListener('libriq:auth-changed', handleAuthChanged);
    window.addEventListener('libriq:page-changed', handlePageChanged);
    window.addEventListener('libriq:sync-request-upload', onLocalChange);
    window.addEventListener('libriq:book:added', onLocalChange);
    window.addEventListener('libriq:book:updated', onLocalChange);
    window.addEventListener('libriq:book:removed', onLocalChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    window.LibriqSyncDebug = { status: debugStatus, pruneOldLocalTombstones };
    window.LibriqSyncPaths = {
      getSyncBooksCollectionSegments,
      getSyncBooksCollectionPath,
    };

    maybeAutoEnable('startup');
  }

  function debugStatus() {
    const firebase = getFirebaseState();
    const user = getResolvedUser();
    const sessionMode = Navigation.getCurrentSessionMode?.() || Navigation.getSessionPreference?.();
    const syncMeta = Storage.getSyncMeta?.() || {};
    const reasons = [];
    if (!enabled) reasons.push('not enabled in storage');
    if (!user) reasons.push('no uid');
    if (!firebase.available || !LibriqFirebase.hasFirestore()) reasons.push('Firestore unavailable');
    if (!isAccountMode()) reasons.push('not account mode');
    if (Navigation.currentPage === 'session' || document.body.classList.contains('session-choice-active')) reasons.push('session choice active');
    if (lastError) reasons.push('listener error');
    const uid = currentUid || user?.uid || null;
    const syncPath = getSyncBooksCollectionPath(uid);
    return {
      enabled,
      userDisabled: isUserDisabled(),
      status,
      attached: listenerAttached,
      uid,
      deviceId: getDeviceId(),
      sessionMode,
      listenerPath,
      syncPath,
      lastSnapshotAt,
      lastWriteAt,
      lastError,
      pending: Boolean(syncMeta.pending),
      pendingSince: syncMeta.pendingSince || null,
      pendingReason: syncMeta.pendingReason || null,
      pendingBookIds: Array.isArray(syncMeta.pendingBookIds) ? syncMeta.pendingBookIds : [],
      pendingDeleteIds: Array.isArray(syncMeta.pendingDeleteIds) ? syncMeta.pendingDeleteIds : [],
      lastSyncAttemptAt: syncMeta.lastSyncAttemptAt || null,
      lastSyncSuccessAt: syncMeta.lastSyncSuccessAt || null,
      ...getTombstoneStats(),
      disabledReasons: reasons,
      firebaseCurrentUserUid: firebase.user?.uid || LibriqFirebase.getCurrentUser()?.uid || null,
      firestoreAvailable: LibriqFirebase.hasFirestore(),
      eligibilityAllowed: isEligible(),
      eligibilityBlockedReason: reasons[0] || null,
    };
  }

  return { init, getState, setEnabled, pauseForOffline, enableWithPrompt, refresh, maybeAutoEnable, onLocalChange, queueUpload, pruneOldLocalTombstones, detachForAccountSwitch };
})();
