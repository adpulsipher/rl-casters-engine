# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

Windows shows "SignPath Foundation" as the publisher of signed RL Career Casters releases.

## What is signed

Only release files built from this repository's own source code by GitHub Actions
(`.github/workflows/release.yml`):

- `RL Career Casters.exe` (the casters)
- `RL Career Casters Settings.exe` (the settings window)
- `RL Career Casters Setup <version>.exe` (the installer)

Voice packs are audio, not programs, and are not signed. Nothing built on a personal computer is
signed.

## Team roles

- Committers and reviewers: [Alex Pulsipher](https://github.com/adpulsipher)
- Approvers: [Alex Pulsipher](https://github.com/adpulsipher)

Every signing request is approved by hand for each release.

## Privacy

This program does not send information about you anywhere unless you ask it to:

- **Check for updates** and **Download** in Settings contact GitHub to list and download new
  versions and voice packs.
- **Make a voice pack** sends the three clips you pick, their words and the names to record to
  a GPU rented on your own [RunPod](https://www.runpod.io) account with your own API key. The
  key is saved on your PC, locked to your Windows account, only if you tick "Remember it", and is
  sent only to RunPod. RunPod's [privacy policy](https://www.runpod.io/legal/privacy-policy)
  covers that GPU. It is deleted when the pack is done.
- The first start downloads the speech models from GitHub.

The casters read Rocket League's local Stats API and, if it's installed, RL Career Hub's save
on your own PC. That stays on your PC.
