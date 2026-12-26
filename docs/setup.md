# Setting up LightSound

Setup takes about two minutes and happens once. You need a **Spotify Premium** account; Spotify
only allows playback in third-party apps for Premium. You don't need a browser: on Linux
LightSound brings its own, and on Windows it uses WebView2.

## 1. Create a Spotify Client ID

Spotify lets a small app work for the person who registered it and up to five others, so everyone
who uses LightSound registers their own. It's free.

1. Go to [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard) and sign in
   with your Spotify account.
2. Click **Create app**. Any name and description will do (for example "LightSound").
3. Under **Redirect URIs**, add exactly:

   ```
   http://127.0.0.1:8989/callback
   ```

   It must be `127.0.0.1`, not `localhost`, and must have no trailing slash.
4. Under **Which API/SDKs are you planning to use?**, tick **Web API** and **Web Playback SDK**.
5. Save, then open the app's **Settings** and copy its **Client ID** (32 letters and digits).
   You don't need the Client Secret.

## 2. Connect LightSound

Open LightSound. On Linux, the first start downloads Widevine, which takes a few seconds (on
Windows it comes with WebView2). The setup screen has three steps:

1. **Add your Client ID:** paste it and click **Save Client ID**. It's stored on your computer
   only.
2. **Connect artist and playlist details (optional):** a second sign-in that you can skip. See
   below.
3. **Connect your library:** your browser opens Spotify's sign-in for your own Client ID.
   Approve access to your playlists and saved music, and return to LightSound.

LightSound opens your library. It appears in Spotify's device list as **LightSound** (you can
rename it in Settings), so you can also start music on it from your phone.

## The optional second sign-in

Spotify's Web API doesn't give apps in its Personal tier an artist's popular songs, how often a
song has been played, or the songs of a few playlists. (Other people's playlists work without this
since December 2026.) Step 2 (also under **Settings → Account**) signs in a second time, using the
client ID of Spotify's own desktop app, and reads those things from Spotify's internal servers. This is an unofficial path: Spotify may block it, and its terms
may not allow it. Skip it if that bothers you; playback and everything else work without it.

## If something goes wrong

**"redirect_uri: Not matching configuration"**: the redirect URI in your Spotify app doesn't
match. It must be exactly `http://127.0.0.1:8989/callback`. Fix it in the dashboard, save, and
try again.

**The sign-in page doesn't come back to LightSound**: something else may be using port 8989.
Close other apps that might use it and try again. **Cancel** stops the waiting sign-in.

**No sound, or an error about Widevine**: on Linux, the first start needs an internet
connection to download Widevine. Restart LightSound once you're online.

**LightSound crashes at start when run from a terminal**: if that terminal belongs to another
Electron app such as VS Code, run `env -u CHROME_DESKTOP lightsound`. The menu entry and the
installed command already do this.

**"Spotify is limiting requests until HH:MM"**: your Client ID used up a request limit of
Spotify's. LightSound stops background requests until the time shown, and everything works again
afterwards. Spotify counts all Client IDs of one account together, so a new one doesn't help.

**Your account isn't allowed to use the app**: Spotify only lets the account that created the
Client ID use it, plus up to five others you add under **User Management** in the dashboard. Use the account that made the Client ID, or add the other account there.

## Logging out

**Settings → Account → Log out** forgets your sign-ins and Client ID on this computer. You can
also remove LightSound's access to your account at
[spotify.com/account/apps](https://www.spotify.com/account/apps/).
