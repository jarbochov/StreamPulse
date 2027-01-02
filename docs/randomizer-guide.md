# Choice Randomizer

Spin a wheel, run a slot-style roller, or draw from a card deck live on OBS to pick games, challenges, or giveaway winners.

![Choice Randomizer Studio with sample choices](images/randomizer-studio.png)

## What it does
- **Three Reveal Modes**: **Wheel**, **Roller**, and **Card Deck** with configurable spin duration and winner celebration.
- **Weighted Odds & Elimination**: Set per-option weights for rarer or more likely picks, and optionally remove winners as you go.
- **Reusable Presets**: Save lists for recurring segments (wheel of challenges, community game picks, punishment wheel).
- **Preset Search, Copies & Links**: Find a preset by name or choice, duplicate it, or bookmark it with its own Studio link.
- **Live Control**: Spin from the Studio, a chat command, **Operator Mode**, or **Bitfocus Companion**.

## How to use it
1. Open **Choice Randomizer**, add your options (with optional weights/colors), and pick **Wheel**, **Roller**, or **Card Deck**.
2. Save as a **Preset** if you plan to reuse the list.
3. Copy the **Overlay URL** into an OBS Browser Source.
4. Click **Spin** (or trigger it via Companion / Chat Bot) when you're ready for the reveal.

## Managing saved presets

- **Search**: Type in the search box above the preset list. Name matches come first, followed by presets that contain a matching choice. Use the arrow keys and **Enter**, or click a result, to open it. **Escape** clears the search.
- **Duplicate**: Click **Duplicate** to copy the saved preset and open the copy. It keeps the choices, weights, and settings, and starts with no spin history, streaks, or eliminated choices. Save your edits first if you want them in the copy.
- **Direct links**: The Studio address always includes the open preset, for example `http://localhost:3000/randomizer-editor.html?preset=jackbox`. Bookmark or copy it to return to that preset. If the preset no longer exists, the Studio says so and opens another one.

To duplicate from Companion or a script, call `GET` or `POST /api/randomizer/presets/:id/duplicate`. See the [API reference](api-reference.md#duplicate-a-saved-randomizer-preset).

[All Features](features.md) · [Download StreamPulse](quickstart.md)
