# Faster first visit, and links search engines can follow

## First visit

Cold visit on a phone (slow 4G, processor slowed 4x), median of 5 runs, both builds served the same way.

| Change | Main content shown (LCP) | Kept? |
|---|---|---|
| Before | 3.74s | |
| Show the sign-in page before Firebase loads, if nobody has signed in on this device | 2.33s | Yes |
| Also preload `js/app.bundle.js` | about 0.17s sooner, but first paint about 0.08s later | No, too small a gain |

People who have signed in on the device before still wait for Firebase, so they never see a flash of the sign-in page.

## Guide links on the sign-in page

The app replaces the static text in `index.html`, and the links to the guides went with it. They are on the sign-in page now.

![Phone, dark](guides-phone.png)
![Phone, light](guides-phone-light.png)
![Desktop](guides-desktop.png)

## Page not found

![Phone](404-phone.png)
![Desktop](404-desktop.png)
