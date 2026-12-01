# Drone_Show707

SKYPIXEL is a browser-based Three.js drone light-show creator with a generated night city, text and image formations, takeoff/landing, and a looping cinematic show.

## Run locally

Serve this folder over HTTP (the Three.js module is loaded from jsDelivr), then open `index.html`. For example:

```sh
python -m http.server 4173
```

## Image detail

Image formations preserve aspect ratio and prioritize Sobel/color edges. Face-region weighting is used when the browser provides its experimental `FaceDetector` API; otherwise sampling falls back to edge and color detail. This is not a dedicated facial-landmark model, so exact facial-feature recognition is not guaranteed.
