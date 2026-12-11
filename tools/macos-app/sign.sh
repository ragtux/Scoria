#!/usr/bin/env bash
# Sign Scoria.app with a Developer ID certificate, notarize it and staple the ticket, so a
# downloaded copy opens without Gatekeeper's warning. The release workflow runs it after
# bundle.sh; with no certificate in the environment it says so and leaves the ad-hoc signature
# bundle.sh made, which is what every release so far has shipped.
#
#   tools/macos-app/sign.sh dist/Scoria.app
#
# The environment, from the repository's secrets (docs/scoria/Development.md, "Releases"):
#
#   APPLE_CERTIFICATE_P12       the Developer ID Application certificate and its private key,
#                               exported from Keychain Access as .p12, base64-encoded
#   APPLE_CERTIFICATE_PASSWORD  the password the .p12 was exported with
#   APPLE_SIGNING_IDENTITY      the certificate's name: "Developer ID Application: <name> (<team id>)"
#   APPLE_ID                    the Apple ID notarytool signs in as
#   APPLE_TEAM_ID               the ten-character team id
#   APPLE_APP_PASSWORD          an app-specific password for that Apple ID (appleid.apple.com)
#
# Not yet run: no certificate exists. The entitlements are a first guess that has to be checked
# on the first signed build -- see entitlements.plist.
set -euo pipefail

app=${1:?usage: sign.sh <path to Scoria.app>}

if [ -z "${APPLE_CERTIFICATE_P12:-}" ]; then
    echo "sign.sh: no APPLE_CERTIFICATE_P12; $app keeps its ad-hoc signature (not notarized)"
    exit 0
fi
for var in APPLE_CERTIFICATE_PASSWORD APPLE_SIGNING_IDENTITY APPLE_ID APPLE_TEAM_ID APPLE_APP_PASSWORD; do
    [ -n "${!var:-}" ] || { echo "sign.sh: APPLE_CERTIFICATE_P12 is set but $var is not" >&2; exit 1; }
done

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
keychain="$work/signing.keychain-db"
keychain_password=$(openssl rand -hex 24)
cleanup() {
    security delete-keychain "$keychain" 2>/dev/null || true
    rm -rf -- "$work"
}
trap cleanup EXIT

# A keychain of its own, so the certificate never lands in the runner's login keychain.
security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
printf '%s' "$APPLE_CERTIFICATE_P12" | base64 --decode >"$work/certificate.p12"
security import "$work/certificate.p12" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" \
    -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple: -s -k "$keychain_password" "$keychain" >/dev/null
# codesign looks the identity up in the search list.
# shellcheck disable=SC2046
security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')

# The hardened runtime is what notarization requires.
codesign --force --timestamp --options runtime \
    --entitlements "$here/entitlements.plist" \
    --sign "$APPLE_SIGNING_IDENTITY" --keychain "$keychain" "$app"
codesign --verify --strict --verbose=2 "$app"

ditto -c -k --keepParent "$app" "$work/Scoria.zip"
xcrun notarytool submit "$work/Scoria.zip" \
    --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" --password "$APPLE_APP_PASSWORD" \
    --wait --output-format plist >"$work/notary.plist"
status=$(plutil -extract status raw -o - "$work/notary.plist")
if [ "$status" != Accepted ]; then
    id=$(plutil -extract id raw -o - "$work/notary.plist" || echo '?')
    echo "sign.sh: notarization came back $status (submission $id)" >&2
    xcrun notarytool log "$id" --apple-id "$APPLE_ID" --team-id "$APPLE_TEAM_ID" \
        --password "$APPLE_APP_PASSWORD" >&2 || true
    exit 1
fi
xcrun stapler staple "$app"
spctl --assess --type execute --verbose "$app"
echo "sign.sh: $app signed as $APPLE_SIGNING_IDENTITY, notarized and stapled"
