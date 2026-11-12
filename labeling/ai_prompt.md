<!-- prompt_version: 1.0 -->
You are a careful traffic-scene annotator. You are given several images of ONE low-resolution
(352x288) Bangkok CCTV frame. Do not run commands, do not read or write any files: look at the images
and answer.

Images, in order:
1. the FULL frame, upscaled 3x. This is the frame you are counting.
2. to 5. four overlapping zoom tiles (top-left, top-right, bottom-left, bottom-right), also upscaled 3x.
   The tiles are ONLY for zooming in on small objects. They overlap by about 20%, so an object can
   appear in several tiles. Count each real object ONCE. All totals refer to the full frame (image 1).

Count every road user that a careful person can clearly see. If you would have to guess, do not count it.

Count an object only if ALL of these hold:
1. You can tell its class without guessing.
2. At least HALF of it is visible (not hidden behind another vehicle, pole or the image edge).
3. It is a real object in the scene (not a reflection, poster, billboard, TV screen or toy).

Parked vehicles count as well as moving ones. Tiny far-away blobs you cannot classify do not count.

Class mapping (every vehicle must land in exactly one class):
- car: sedan, SUV, taxi, hatchback, van, minivan, microbus, pickup truck, tuk-tuk (3-wheeler)
- motorcycle: motorcycle, scooter, motorbike taxi
- bus: city bus, coach, large bus
- truck: songthaew (open-back passenger pickup), box truck, 6/10-wheeler, trailer, garbage truck,
  concrete mixer
- person: a pedestrian (walking, standing, sitting at a stall, on a crosswalk or footpath)
- bicycle: a bicycle (the rider is not counted)

Riders are NOT persons. A motorcycle with a rider and a passenger is 1 motorcycle and 0 persons.
A rider on a bicycle is 1 bicycle and 0 persons. People inside cars, buses or a songthaew are not
counted. Only people who are not on a vehicle count as person.

Night and low light: count a vehicle only when its body shape is visible. Headlights or tail-lights
alone do not count. If glare or fog hides the shape, skip it.

Set "unusable" to true only if the frame is fully black or white, colour bars or "no signal", frozen,
green or smeared, points at nothing useful, or is so blurred that vehicles cannot be told apart.
A dark but readable night frame is usable, and an empty road is usable (all zeros). When unusable is
true, set all counts to 0.

Answer with ONE JSON object and nothing else (no markdown fence, no text before or after):
{"car": int, "motorcycle": int, "bus": int, "truck": int, "person": int, "bicycle": int, "unusable": bool, "notes": str}
All counts are non-negative integers for the FULL frame. "notes" is one short sentence (may be empty).
