#!/bin/sh
# Renders the icons from the masters, `crates/noema-ade/icons/icon.svg` and
# `icon-dark.svg`: the app's icon in every size from the light one, a picture
# of the dark one, and the page's two, which leave out a macOS icon's margin.
# Needs `rsvg-convert`, and on macOS `iconutil` for the `.icns` file.
set -eu
cd "$(dirname "$0")/../crates/noema-ade/icons"

render() {
    rsvg-convert --width "$1" --height "$1" icon.svg --output "$2"
}

render 1024 icon.png
render 32 32x32.png
render 128 128x128.png
render 256 128x128@2x.png
rsvg-convert --width 1024 --height 1024 icon-dark.svg --output icon-dark.png

for mark in icon icon-dark; do
    sed 's/viewBox="0 0 1024 1024"/viewBox="100 100 824 824"/' "$mark.svg" > "../../../ui/public/$mark.svg"
done

if command -v iconutil >/dev/null; then
    set=$(mktemp -d)/icon.iconset
    mkdir "$set"
    for size in 16 32 128 256 512; do
        render "$size" "$set/icon_${size}x${size}.png"
        render "$((size * 2))" "$set/icon_${size}x${size}@2x.png"
    done
    iconutil --convert icns --output icon.icns "$set"
    rm -r "$set"
fi
