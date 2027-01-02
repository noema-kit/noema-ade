#!/bin/sh
# Renders the icons from the mark's two masters in `crates/noema-ade/icons`:
# `icon.svg`, and `icon-small.svg` for 32 pixels and below. The page's own
# `icon.svg` leaves out a macOS icon's margin.
# Needs `rsvg-convert`, and on macOS `iconutil` for the `.icns` file.
set -eu
cd "$(dirname "$0")/../crates/noema-ade/icons"

render() {
    rsvg-convert --width "$1" --height "$1" "$2" --output "$3"
}

render 1024 icon.svg icon.png
render 32 icon-small.svg 32x32.png
render 128 icon.svg 128x128.png
render 256 icon.svg 128x128@2x.png

public=../../../ui/public
sed 's/viewBox="0 0 1024 1024"/viewBox="100 100 824 824"/' icon.svg > "$public/icon.svg"
cp icon-small.svg "$public/icon-small.svg"

if command -v iconutil >/dev/null; then
    set=$(mktemp -d)/icon.iconset
    mkdir "$set"
    # None of 16 or 32 pixels: macOS 27 lays those on a grey plate, and scales
    # a larger one down where the file has none.
    render 64 icon.svg "$set/icon_32x32@2x.png"
    for size in 128 256 512; do
        render "$size" icon.svg "$set/icon_${size}x${size}.png"
        render "$((size * 2))" icon.svg "$set/icon_${size}x${size}@2x.png"
    done
    iconutil --convert icns --output icon.icns "$set"
    rm -r "$set"
fi
