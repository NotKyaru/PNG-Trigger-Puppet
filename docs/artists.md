# Drawing a model for PNG-Trigger Puppet

This page is for the artist. A model is one layered PSD. The app turns the head in 3D with the streamer's mouse: each
layer on the head slides by how far in front of the face (or behind it) it is, so the bangs move more than the eyes,
and the back hair moves the other way. The more separate layers, the more alive it looks. No rigging is needed.

## Start from the template

In the app, open **Model** and press **Get a template for your artist**. It saves `PNG-Trigger Puppet template.psd`
(2000×2000) to Downloads. It holds a plain stand-in character in the right layers. Open it in the app as it is to
see the head turn, then draw over each layer or replace its pixels, keeping the layer names. Resize the canvas if
you like (3000–4000 px is a good size).

Layers, from the bottom of the layers panel to the top, inside a group named `idle`:

| Layer | What it is | On the head |
|---|---|---|
| `back hair` | hair behind the head | behind: slides the other way |
| `body` | neck, body, arms | no |
| `ears` | the ears | level with the head |
| `head` | the face and head shape **without** eyes, mouth or hair | the head itself |
| `blush` | blush, cheek marks | face |
| `eyes open` | the whites of the eyes | face |
| `pupils` | the pupils and their shine: they look around, clipped to the eye whites | face |
| `eyes closed` | closed eyes, for the blink; leave it hidden | face |
| `mouth closed` | the mouth while quiet | face |
| `mouth open` | the mouth while talking; leave it hidden | face |
| `brows` | eyebrows: they lift with the voice | face |
| `bangs` | the hair in front | in front: slides the most |

Name the eye layers `eyes open` and `eyes closed` exactly as written, so the blink and the pupils work.

A layer named `head` (or `face`) becomes the head that turns. Layers drawn over it come onto it by themselves;
names like `bangs`, `back hair`, `ears`, `eyes` and `mouth` tell the app where on the head each one is. Any other
name works too: a layer in front of the head counts as part of the face, one behind it as back hair. The streamer
can change any of it in **Edit model** → **Where on the head is it?**

## Tips

- **Paint under what slides.** When the head turns, the bangs and eyes slide a little and show what is behind them.
  Paint the forehead fully under the bangs, and skin under the eyes and mouth. Draw the back hair a bit wider than
  you would see it.
- **Keep the face off the head layer.** Eyes, mouth, brows and blush each on their own layer; they are what moves.
- **Draw whole eyeballs.** Pupils slide inside the eye whites, and the whites clip them. Draw the whole pupil and
  iris, not only the part the lids leave visible, and paint the whites a little past the lids, so the whole pupil
  and iris sits inside the whites' outline.
- **Split more for more life.** Side locks of hair, a hat, earrings: each one can move on its own (hair swings
  and bends along its length, the hat sits in front, and so on). Long, separate locks bend best.
- **Hidden layers are the alternates.** Closed eyes and an open mouth stay hidden in the file; the app shows them
  for the blink and while talking.
- **Merge effects first.** Layer effects (shadow, stroke, glow) and blend modes other than Normal are not drawn:
  merge them into the layer before sending the file. Clipping masks and layer masks are fine as they are: they are
  drawn into the layer they clip.
- **Name hair as hair.** Layers or folders named like `hair`, `bangs`, `ponytail`, `braid` or `ahoge` swing like
  hair right away.
- **Give each layer its own name.** Folders are fine (`Left/hair`, `Right/hair`). Two layers named the same in one
  folder work, but if a new version has more or fewer of them, **Update art from PSD** refuses it.
- **More poses are groups.** Add groups named `reload` and `aim` next to `idle`, each with its own copy of the layers,
  for the reload and aim poses. Each group's `head` turns on its own.
- **A new version keeps the setup.** When you send an updated PSD with the same layer names, the streamer uses
  **Advanced** → **RIG** → **Update art from PSD…** and keeps everything they set up.
