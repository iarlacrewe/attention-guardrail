# Lantern Store assets

Original pixel Lantern mark, warm ivory, sage and slate. Body text and native X typography remain readable UI fonts.

The four 1280×800 screenshots show the installed extension with synthetic fixture data. They contain no account content. Regenerate after building Chrome:

```sh
python3 scripts/store_assets.py --output store-assets
cp dist/chrome/icons/icon-128.png store-assets/icon-128.png
```

Use the icon and screenshots on the existing Store item. Save listing changes as a draft; the verified main-merge workflow uploads and submits the extension package.
