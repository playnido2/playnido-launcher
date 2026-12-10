<div align="center">

# 🎮 Playnido

### Every game you own. One place. Built for the couch.

Playnido turns your Windows PC into a game console: all your PC libraries and your consoles in one big-screen launcher you drive with a controller.

[![Version](https://img.shields.io/badge/version-1.0-2f6fd9?style=for-the-badge)](../../releases/latest)
[![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4?style=for-the-badge&logo=windows&logoColor=white)](../../releases/latest)
[![Free](https://img.shields.io/badge/price-free-1db954?style=for-the-badge)](../../releases/latest)
[![No install](https://img.shields.io/badge/install-not%20needed-8a3fd0?style=for-the-badge)](../../releases/latest)

### **[⬇️ Download Playnido 1.0](../../releases/latest)**

**English** · [Español](README.es.md) · [Français](README.fr.md) · [Deutsch](README.de.md) · [Italiano](README.it.md) · [Português](README.pt.md) · [中文](README.zh.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Русский](README.ru.md)

</div>

---

## Why Playnido?

Your games are scattered: some on Steam, some on Epic, some on GOG, more on Xbox, PlayStation and Switch. Each one lives in its own app, with its own window, its own login, its own store.

**Playnido brings them all together** on one clean, full-screen home that feels like a console. Pick up your controller, choose a game, play. No mouse, no hunting through launchers.

## ✨ Highlights

### 🕹️ One library for everything
Steam, Epic Games, GOG, Xbox (PC), EA app, Ubisoft Connect, Battle.net, Riot Games and Rockstar Games, all in a single grid. Installed games launch instantly; the ones you own but haven't installed are one click away.

### 🎮 Made for the controller
Works with Xbox, PlayStation and Switch controllers out of the box. Every screen is controller-first, with an on-screen keyboard when you need to type. Tap the guide button in any game to jump back to Playnido.

### 📺 Your consoles, on your PC
Got a capture card? Play your **PlayStation, Switch or Xbox** right inside Playnido, full screen, with the image enhanced by your PC's graphics card: frame generation, upscaling and HDR. No capture card? **PS5 and Xbox Series** stream over your home network with Remote Play.

### 🏆 All your progress in one place
Playtime from Steam, Xbox, PlayStation and Nintendo, plus achievements and trophies from Steam, Xbox and PlayStation, side by side. Playnido also tracks your hours itself while you play.

### 👥 Friends at a glance
See who's online and what they're playing across Steam, Xbox and PlayStation, and get a heads-up when friends come online.

### 💸 Never overpay
Looking at a game? Playnido compares prices across official stores and trusted key shops, and shows only keys that work in your country. There's also a **Credit** section with PlayStation, Nintendo eShop and Xbox gift cards selling below face value.

### 🎬 A home that looks alive
Official trailers play quietly in the background as you browse, just like a console store.

### 📱 Your apps too
Spotify, Discord, YouTube, Netflix, Twitch and more open from Playnido and work with your controller. Apps you're not using close themselves after a while, so your game gets more memory.

### 🌍 Your language, your region
Available in English, Español, Français, Deutsch, Italiano, Português, 中文, 日本語, 한국어, Türkçe and Русский, with store prices from your own country.

### ⚡ Light and simple
No installer, no account, no ads. Unzip, open, play. It can even start with Windows and replace the desktop for a true console feel.

## 🚀 Getting started

1. **[Download Playnido 1.0](../../releases/latest)** (`Playnido-win32-x64.zip`).
2. Unzip it anywhere and open **`Playnido.exe`**.
3. A quick first-run setup asks for your language, country and consoles. Done in a minute.

> **"Windows protected your PC"?** Playnido isn't code-signed yet. Click **More info › Run anyway**.

## ❓ FAQ

<details>
<summary><b>Does it cost anything?</b></summary>

No. Playnido is free, with no ads and no account. Some store links in the price comparison are affiliate links: if you buy, the store gives Playnido a small commission, at no extra cost to you. You can turn them off in **Settings › Affiliate links**.
</details>

<details>
<summary><b>What about my data?</b></summary>

It stays on your PC. Only Playnido friends and Ideas & problems use Playnido's server; nothing else is collected. Connected accounts are stored encrypted on your computer and can be disconnected at any time. [Privacy policy](https://playnido2.github.io/playnido/privacy.html).
</details>

<details>
<summary><b>Do I need to connect my accounts?</b></summary>

No. Installed games show up on their own. Connecting accounts is optional and adds the games you own but haven't installed, plus playtime, achievements and friends.
</details>

<details>
<summary><b>What do I need for the console features?</b></summary>

For capture-card play, just a capture card: its capture engine, **Playnido Capture**, comes built in. For Remote Play, a PS5 or Xbox Series on the same network.
</details>

<details>
<summary><b>How does it update?</b></summary>

By itself: when there's a new version, Playnido lets you know and installs it in about a minute, keeping your accounts and settings. You can also check in **Settings › Updates**.
</details>

<details>
<summary><b>Does it work in my country?</b></summary>

Yes. Pick any country in the world in **Settings › Region**: store prices are shown in your currency, and only keys you can redeem there appear. Exchange rates by [ExchangeRate-API](https://www.exchangerate-api.com).
</details>

## 🛠️ Build from source

```bash
npm install
npm start        # run it
npm run pack     # build release/Playnido-win32-x64
```

The helpers in `native/*/bin` are built with each folder's `build.bat`, using the C# compiler that ships with Windows (.NET Framework 4.8). Playnido Capture's builds in `native/capfix/bin` come from the complete source in `native/capfix/fuente-ce` (ConsoleEnhancer, GPL-3.0) and `native/capfix/fuente-puente` (PS5 bridge, AGPL-3.0).

## Notes

- **Unofficial connections.** Sony and Nintendo don't offer an official way for other apps to read your library. Those connections are optional, read-only, use your own account and explain this before you connect.
- **NVIDIA, AMD and Intel files.** The capture engine carries each vendor's original files, unmodified and signed, under their licences. Playnido doesn't include or download any modified vendor file, or anything that bypasses a vendor's checks. Playnido Capture's engine has no Neural Rendering ("DLSS 5"): it needed an NVIDIA DLL that can't be used outside the games it comes with, so Playnido doesn't use, look for or add it, and the engine has none of its code (nor anything from Magpie). Updating Playnido removes the old pieces from the capture folder.
- **Trademarks.** Playnido is an independent project, not affiliated with, endorsed or sponsored by Sony, Microsoft, Nintendo, Valve, Epic Games, NVIDIA or any other company mentioned. All trademarks belong to their owners and are used only to identify platforms and stores.
- **Credits.** Brand logos from [Simple Icons](https://simpleicons.org) (CC0), icons from [Phosphor](https://phosphoricons.com) (MIT), [Saira](https://fonts.google.com/specimen/Saira) font (OFL). Prices from other PC stores: the [IsThereAnyDeal](https://isthereanydeal.com) API and Fanatical's affiliate API (through Playnido's server); genres from [Wikidata](https://www.wikidata.org). Playnido Capture is built on [ConsoleEnhancer](https://github.com/IanRog29/ConsoleEnhancer) (GPL-3.0; licenses included in its download).

---

<div align="center">

Made for playing from the couch ❤️ · [Website](https://playnido2.github.io/playnido/) · [Contact](https://github.com/playnido2/playnido/issues)

</div>
