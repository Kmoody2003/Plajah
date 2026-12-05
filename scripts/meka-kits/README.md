# MEKA factory kits

Builds MEKA's "Plajah kits" (recorded acoustic drums with velocity layers and round robins) from
open-licensed multi-sampled libraries.

1. Download the libraries to `D:/plajah-tmp/drumkits/<name>/src` (see `DL` and the kit configs in
   `build_kits.py`). The Karoryfer kits are CC0. Naked Drums and DRSKit are CC BY 4.0, so their
   credit line must stay visible.
2. `python -E -P inventory.py <Samples dir>` lists pieces, velocity layers, round robins and mics.
3. `python -E -P build_kits.py <kit-id|all>` mixes the mics of each take into one one-shot, trims
   it, keeps the natural soft/hard level difference, and writes `out/files/{sha256}.flac` plus
   `out/manifest.json`. `check_srcs.py` flags mic folders that matched nothing.
4. Upload: `gcloud storage rsync out/files gs://<bucket>/meka/kits/v1 --content-type=audio/flac
   --cache-control="public, max-age=31536000, immutable"
   --custom-metadata=firebaseStorageDownloadTokens=<token.txt>`
5. `python -E -P gen_ts.py` writes `services/melos/beats/kits/factoryKitData.ts`.
6. `npx tsx --test tests/melosFactoryKits.test.ts`

`demo.py <kit-id>` renders a 4-bar groove from the built files for a listen.
