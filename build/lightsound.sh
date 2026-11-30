#!/bin/sh
# castLabs Electron crashes its sandboxed zygote when CHROME_DESKTOP is set
# (castlabs/electron-releases#165), e.g. when started from another Electron app.
unset CHROME_DESKTOP
exec "/opt/LightSound/lightsound" "$@"
