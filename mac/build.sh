#!/bin/sh
# Builds "Tally Scan.app" and an installer that puts it in /Applications. Run on a Mac: mac/build.sh <version>
set -e
cd "$(dirname "$0")"
V=${1:?version}
swift build -c release --arch arm64 --arch x86_64
BIN=$(swift build -c release --arch arm64 --arch x86_64 --show-bin-path)
rm -rf out; APP="out/root/Applications/Tally Scan.app"; mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" out/icon.iconset
cp "$BIN/TallyScan" "$APP/Contents/MacOS/"
sed "s/VERSION/$V/g" Info.plist > "$APP/Contents/Info.plist"
for s in 16 32 128 256 512; do
  sips -z $s $s icon.png --out out/icon.iconset/icon_${s}x$s.png >/dev/null
  sips -z $((s * 2)) $((s * 2)) icon.png --out out/icon.iconset/icon_${s}x$s@2x.png >/dev/null
done
iconutil -c icns out/icon.iconset -o "$APP/Contents/Resources/TallyScan.icns"
codesign --force --sign - "$APP"
pkgbuild --analyze --root out/root out/parts.plist >/dev/null
/usr/libexec/PlistBuddy -c 'Set :0:BundleIsRelocatable false' out/parts.plist
pkgbuild --root out/root --component-plist out/parts.plist --identifier be.ianbauters.tallyscan --version "$V" --install-location / "out/Tally-Scan-$V.pkg"
