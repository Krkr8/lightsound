#!/bin/sh
# The launcher is shipped by the package itself as /usr/bin/lightsound (so the
# old 0.x package's file is replaced cleanly on upgrade). Here we only give
# chrome-sandbox the setuid bit the Chromium sandbox needs.
set -e
chown root:root /opt/LightSound/chrome-sandbox
chmod 4755 /opt/LightSound/chrome-sandbox
