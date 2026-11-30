#!/bin/sh
# The launcher is shipped by the package itself as /usr/bin/lightsound (so the
# old 0.x package's file is replaced cleanly on upgrade). Here we only give
# chrome-sandbox the setuid bit the Chromium sandbox needs.
set -e
chown root:root /opt/LightSound/chrome-sandbox
chmod 4755 /opt/LightSound/chrome-sandbox

# electron-builder forbids overriding Exec in the .desktop template, so point
# menu launches at the launcher (which unsets CHROME_DESKTOP) here.
DESKTOP=/usr/share/applications/lightsound.desktop
if [ -f "$DESKTOP" ]; then
  sed -i 's|^Exec=.*|Exec=lightsound %U|' "$DESKTOP"
fi
update-desktop-database -q /usr/share/applications 2>/dev/null || true
gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor 2>/dev/null || true
