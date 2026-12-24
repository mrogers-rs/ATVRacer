# ATV Racer

A portrait 3D ATV racing and freestyle game for the browser. Plain ES modules and three.js, no build step.

## Play locally

```bash
npm start
```

Then open the address it prints. Any static file server works.

## Modes

| Mode | What you do |
| --- | --- |
| Quick Race | Six riders at any venue |
| Championship | Six rounds, points per finish |
| Knockout | Last place is eliminated on each buzzer |
| Time Trial | Chase the ghost of your best lap |
| Freestyle | Two minutes for the highest trick score |
| Big Air | Five jumps scored on distance, height and style |
| Free Ride | No rules |

Venues: Ironworks Arena, Sundown Bowl and Skyline Park (stadiums); Red Mesa, Timber Ridge, Saltwind Dunes and Frostline Pass (outdoor).

## Controls

| | Touch | Keyboard |
| --- | --- | --- |
| Steer, lean | Left stick | Arrows or WASD |
| Gas | Right pedal | Space, X or K |
| Brake | Left pedal | Shift, Z or J |
| Reset | Arrow button | R |
| Pause | Pause button | P or Esc |

- **Preload:** pull back on the way up a jump and release at the lip.
- **Flips and spins:** hold the stick in the air. Let go and the quad levels itself.
- **Tricks:** in the air, press gas or brake afresh with a stick direction. Hold to stretch it and release before landing.

Gamepads work too.

## Deploy to Cloudflare Pages

Connect the repository, leave the build command empty and set the output directory to `/`.

## Code

- `js/main.js` app shell, `js/session.js` one race or outing, `js/modes.js` rules and scoring, `js/ui.js` menus and HUD
- `js/venues.js` venue definitions, `js/world.js` terrain and track generation
- `js/physics.js` vehicle physics, tricks and AI, `js/specs.js` ATVs, paints and rivals
- `js/atvmodel.js`, `js/rider.js` sculpted models. After changing them run `npm install` and `npm run bake` to regenerate `assets/models.txt`
- `js/terrain.js`, `js/scenery.js`, `js/stadium.js`, `js/stage.js`, `js/fx.js` rendering
- `js/audio.js`, `js/enginesynth.js` sound. Engines and crowd come from field recordings (`tools/build-sounds.py`), impacts and surface noise are synthesised

```bash
npm test
```

## Credits

- [three.js](https://threejs.org), MIT
- Ground textures and skies: Texture Haven, CC0 Textures and HDRI Haven (now Poly Haven and ambientCG), CC0, by way of the `aframe-enviropacks` package
- Engine and crowd recordings from Freesound, all CC0: QUAD ride (monosfera), Yamaha Tenere 250 (Singular_Estudio), CRM 250 onboard (martian), Harley Davidson RoadKing (valeriocn), Millerntor Stadium crowd (itmightgetloud)
- Barlow Condensed, SIL Open Font License (`assets/fonts/OFL.txt`)

Riders, machines, venues and sponsors are fictional.
