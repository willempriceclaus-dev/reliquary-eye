# Reliquary eye

A diseased eye held open in a gothic medical machine, drawn live with WebGL 2. Everything is generated in the browser: no photos and no textures to download.

Open `index.html` from any web server.

| Input | What it does |
| --- | --- |
| Move | The eye follows the pointer |
| Click or hold | Raises a lantern; the pupil tightens |
| Hold still for 8 seconds | More pupils open |
| Scroll or pinch | Moves closer |
| Right-drag | Moves the camera around the machine |
| Double-click, or a number key | Blinks and returns with another iris |
| Space, F, M | Blink, full screen, mute |
| P | Shows frame rate, graphics card and drawing size |

Resolution follows your graphics card: the page starts below full size and climbs while there is room. If the browser is not using the graphics card at all, the still stays up with a note saying so.

Sound starts on the first click. `still.jpg` shows while the page loads and stays up if WebGL 2 is not available. The stills and preview are renders of this page.

`three.min.js` is three.js r160 (MIT licence, https://threejs.org). It only builds the machine's geometry. The renderer and shaders are in `eye.js`.
