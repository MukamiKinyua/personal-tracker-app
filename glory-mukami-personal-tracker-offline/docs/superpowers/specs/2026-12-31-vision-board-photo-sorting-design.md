# Vision Board: sort photos for me

**Why:** get many inspiration pictures onto the right areas without choosing
an area by hand for each one.

## Approaches

- **AI service (chosen).** Better with abstract areas and words in pictures.
  Needs a key; each picture is sent to the provider. First built with Claude
  (paid), then changed to Gemini's free tier at the user's request, accepting
  that Google may use and review what is sent.
- **On-device model.** No key or fee, pictures not sent for sorting. Large
  first download and likely more wrong suggestions.

## Behaviour

1. A "Sort photos for me" button on the Vision Board. Choose several photos.
2. Each photo is resized as usual and sent to the app's own server, which
   asks Google's Gemini which of the 24 areas fits best. Signed-in users only.
3. A review list shows each thumbnail with its suggested area, changeable
   from a list of all 24, or removable.
4. Nothing is saved until "Add to board". Saving works as manual adding does.

## Rules

- The API key lives only on the server (`GEMINI_API_KEY`, set on Render).
  Without it the button says sorting is not set up.
- At most 30 photos per go, to bound cost.
- If a photo cannot be sorted, it stays in the list for the user to place.
- The server does not keep pictures sent for sorting.
- Manual "Add photos" is unchanged.

## Not included

Video, finding the original of a picture online, and writing captions.

## Left to the builder

The model and request limits, to be checked against current API docs.
