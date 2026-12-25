<p align="center"><img src="docs/cover.jpg" alt="Claude Code in your Safari: a Safari window with the bar that shows each step" width="100%"></p>

<h1 align="center">Where are my Mac people who use Safari? 🙋</h1>

<h3 align="center">This is a Safari browser skill for Claude Code. It is for us.</h3>

<p align="center">Claude Code works in <b>your own Safari</b>, where you are already signed in.<br>In the background, with every step on screen and a Stop button for you.</p>

<p align="center"><a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-d97757"></a> <img alt="macOS" src="https://img.shields.io/badge/macOS-Safari%2017.2%2B-141414"> <a href="https://github.com/AsimRauf/safari-browser-skill/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/AsimRauf/safari-browser-skill?color=f2b441&label=stars"></a></p>

<p align="center"><b>If it saves you a click, <a href="https://github.com/AsimRauf/safari-browser-skill">give it a star</a>.</b> It helps other Safari people find it.</p>

![Claude fills in a form, points at a button for you to press, and hides names](docs/demo.gif)

## What it does

| | |
|---|---|
| <img src="docs/icons/list.svg" width="22"> **You see every step.** The bar names what is happening, how long it took and what failed. Pause it, or press Stop and every command refuses until you say go on. | ![List of steps with times, and the bar with Pause and Stop](docs/steps.jpg) |
| <img src="docs/icons/mouse-pointer.svg" width="22"> **Show me how.** It dims the page, points at one button and waits for you to press it. Good for learning a tool, or for the click that should be yours. | ![A dimmed page with one bright button and a note](docs/show.jpg) |
| <img src="docs/icons/eye-off.svg" width="22"> **Hide private things.** Covers pictures, emails, phone numbers, linked names and any name you give, in screenshots and videos. | ![The same team list before and after hiding](docs/hide.jpg) |
| <img src="docs/icons/crosshair.svg" width="22"> **Point at it.** You click the thing you mean, and Claude knows which one it is. The page does not react to that click. | ![A table cell picked with the pointer](docs/pick.jpg) |

And also:

- <img src="docs/icons/film.svg" width="18"> **Replay video:** records the steps as MP4 or GIF and leaves out the thinking time. The GIF above was made with it.
- <img src="docs/icons/repeat.svg" width="18"> **Saved runs:** keep the steps that worked and play them again with other values.
- <img src="docs/icons/table.svg" width="18"> **List to spreadsheet:** the biggest table or list on a page as a CSV file.
- <img src="docs/icons/bell.svg" width="18"> **Page watch:** a Mac notification when something new shows up.

## Install

```bash
git clone https://github.com/AsimRauf/safari-browser-skill ~/.claude/skills/safari-browser
```

Then, in Safari:

1. Settings > Advanced > tick **Show features for web developers**
2. Settings > Developer > tick **Allow JavaScript from Apple Events**

The first time, macOS asks whether your terminal or editor may control Safari. Screenshots also need Screen Recording permission for that app. For videos, install ffmpeg (`brew install ffmpeg`).

> The second tick lets any app that may control Safari run code in open pages. Untick it when you are not using the skill, if you prefer.

Now ask Claude Code something like:

- "Open my calendar in Safari and tell me what is on Monday"
- "Show me how to add a teammate in this app"
- "Save the client table on this page as a spreadsheet"
- "Watch this page and tell me when a new comment comes in"

## Use it by hand

```bash
S=~/.claude/skills/safari-browser/safari.sh
$S say "Writing the client note"
$S open https://example.com
$S read                               # headings, text, and [e12] refs for everything clickable
$S fill "Client name" "Fjord Outdoor"
$S click "Save note"
$S keep client-note 2                 # turn the last two steps into a run
$S done                               # closes Claude's window, never yours
```

`$S help` lists every command.

## Safari skill or Claude in Chrome?

| | This skill | Claude in Chrome |
|---|---|---|
| Browser | Safari, with your sign-ins | Chrome, with your sign-ins |
| Where it works | A window of its own, behind your work | Tabs in your Chrome |
| Install | Clone, then two ticks in Safari | Easier: install the extension |
| Page pop-ups | Answered with Cancel, work goes on | Can block the page |
| File upload | No | Yes |
| Made by | Me, unofficial | Anthropic |

If you live in Chrome, use Claude in Chrome. If you live in Safari, this is for you.

## Good to know

- **It refuses** to fill in fields that look like passwords, card numbers, ID numbers, codes or keys (except on localhost). The skill also tells Claude to ask you before it sends, buys, posts or deletes. That second part is an instruction and not a lock, so keep an eye on the bar.
- **Pictures and videos need a visible corner.** Safari stops drawing a window that is covered completely. Reading, clicking and typing still work.
- **Hiding is a help and not a guarantee.** It can miss a name that is plain text. Look at the picture before you share it.
- **Not possible:** file upload, and content inside frames from another site.
- Some sites do not allow automation. Check their rules.
- Everything runs on your Mac. The skill has no server and no tracking. Claude sees what it reads on the page, as with any browser tool.

## Files

`SKILL.md` instructions for Claude · `safari.py` the commands · `core.js` the page side · `tests/check.sh` runs a check in your Safari

## Contributing

Found a page where it fails? Open an issue with the address and what you asked for. Pull requests are welcome.

## Licence

[MIT](LICENSE) © 2026 Asim Rauf. Icons: [Feather](https://github.com/feathericons/feather) (MIT), through [Streamline](https://www.streamlinehq.com/icons/feather-line).

This is an independent project. It is not made or endorsed by Anthropic or Apple. Claude is a trademark of Anthropic, Safari and macOS are trademarks of Apple. The Claude icon is not part of this repository; the bar uses it only when Claude Code's editor extension is already on your Mac. People and companies in the demo are made up.
