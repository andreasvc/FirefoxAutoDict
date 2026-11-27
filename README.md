# FirefoxAutoDict

FirefoxAutoDict is a maintained fork of [Kimsey0's FirefoxAutoDict](https://github.com/kimsey0/FirefoxAutoDict). It selects a Firefox spell-checking dictionary based on the language you type in a text field.

## Install

Use a signed XPI from the [fork's releases](https://github.com/andreasvc/FirefoxAutoDict/releases) when available. For a local checkout or unsigned build, use the temporary installation steps below. The fork targets desktop Firefox 140 or later.

Install a [Firefox spelling dictionary](https://addons.mozilla.org/firefox/language-tools/) for each language you want to use. Firefox chooses among the installed dictionaries.

## How it works

Firefox's built-in language detector runs when you focus a field or pause typing for about half a second. The extension changes the field's language hint when the detector reports a reliable majority language. Short or mixed-language text can leave the current dictionary in place. Clearing a field removes any language hint added by the extension.

The extension works with spell-checkable text inputs, textareas, and editable elements on ordinary web pages. In rich-text and plain-text `contenteditable` editors, Firefox applies the new language when you leave and refocus the editor. Editors in iframes and shadow DOM are outside the current scope.

Starting with Firefox 153, opening an editor via `file://` requires the **Access local files on your computer** permission in the extension's settings. [Mozilla's file access documentation](https://blog.mozilla.org/addons/2026/07/23/firefox-153-webextensions-api-updates/)

An explicit `lang` on the field is an opt-out for site authors. A language inherited from the page can be overridden, and matching regional tags such as `en-GB` are kept. Fields with spell-checking turned off and password fields are skipped. You can choose a dictionary for a site in Firefox's **Languages** context menu. Firefox gives a saved site dictionary preference priority over the field language. To turn off automatic detection everywhere, disable the extension in `about:addons` and reload open pages.

## Privacy

The extension needs page access to detect edits and set a language hint on the field. It passes text to Firefox's built-in detector on your device. It makes no network requests, loads no external code, collects no telemetry, and saves no typed text.

## Develop and test

1. Use **This Firefox → Load Temporary Add-on** in `about:debugging` and select `manifest.json` or the packaged ZIP.
2. Serve [test/editors.html](test/editors.html) over localhost. Run `python3 -m http.server 8000 --bind 127.0.0.1 --directory test` and open `http://127.0.0.1:8000/editors.html` in Firefox. Try the English and Dutch samples in the standard and dynamically added fields. Check the active dictionary in the **Languages** context menu. Test selection and undo/redo after switching, and refocus the editable elements to check their dictionaries.
3. Run the tests and Mozilla's extension validator. Node.js and `web-ext` are development tools. The extension has no runtime dependencies.

```sh
node --test
web-ext lint --warnings-as-errors --ignore-files README.md CHANGELOG.md test 'test/**'
web-ext build --ignore-files README.md CHANGELOG.md test 'test/**'
```

## Release

Build the ZIP and upload it to the AMO Developer Hub for signing. Choose self-distribution for an unlisted release. [AMO Developer Hub](https://addons.mozilla.org/developers/)

For command-line signing, set `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` in your environment and run the following.

```sh
web-ext sign --channel=unlisted --ignore-files README.md CHANGELOG.md test 'test/**'
```

Install the signed XPI in a regular Firefox profile and repeat the English and Dutch check after restarting. Tag the verified source with the manifest version (for example, `v1.1.0`) and attach the signed XPI to the corresponding GitHub release. [Mozilla's signing guide](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/)

## Credits

Original extension by [Kimsey0](https://github.com/kimsey0). Licensed under the [MIT License](LICENSE.md). The language icon is by A’ Design Award & Competition, Onur Müştak Çobanlı, and Farhat Datta. [Language Icon](https://www.languageicon.org/)
