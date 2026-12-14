# Chat Bot

Automate routine chat replies, timed reminders, word triggers, and live announcements for your polls, trivia, tier lists, and donations—running locally alongside SocialStream Ninja and Twitch.

![Chat Bot Studio with sample commands](images/chatbot-studio.png)

## What it does
- **Custom Commands & Triggers**: Create `!commands` and keyword triggers with role permissions, user/global cooldowns, and silent background actions (like spinning the Randomizer without spamming chat).
- **Show Announcements**: Automatically post Poll options, Tournament matchups, Tier List voting prompts (`!tier`) + consensus results, and Trivia questions (`!a`/`!b`/`!true`) + answer reveals.
- **Donation Announcements**: Announce donations above a minimum threshold (default `$50`) using `{user}`, `{amount}`, `{message}`, and `{{placeholder|money}}` formatting—deduplicated automatically across sources.
- **Optional Community Messages**: Off by default; enable welcome-back greetings and personal milestone messages with shared cooldown spacing when Community Insights is active.

## How to use it
1. Connect **SocialStream Ninja** or **Twitch** in Settings so chat messages flow into StreamPulse.
2. Open **Chat Bot**, add your `!commands`, timed messages, or triggers, and set cooldowns/permissions.
3. Toggle on announcements for **Trivia**, **Tier Lists**, **Polls**, or **Donations** under **Settings**.
4. Flip the bot switch **On** when you go live (or toggle it from **Operator Mode** / **Companion**).

[All Features](features.md) · [Download StreamPulse](quickstart.md)
