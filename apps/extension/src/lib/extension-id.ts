/**
 * 拡張 ID を固定するための公開鍵（manifest の key）。公開鍵なのでリポジトリに置いてよい。
 * 変更すると拡張 ID が変わり、EXTENSION_ALLOWED_ORIGINS の更新が必要になる。
 */
export const DEFAULT_EXTENSION_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA5uYnmnlLSgjfz85Fh0xZH3/tZe0RNNW8Doqdv+UgSHLKOeGNb1p8LN4CSECdJOQwardxl6uJHxx/wbhdoZsig0f3YjFls517LcgmggOr8uy0wj1dkP8P29DNTVxRLTHt6//C91IJzxdrRyXDebHbGBds3DTaIQfiIVG3+zV6UfCXMQTXBPC0nEfMF6Wakg6dBwRpjoioeXc9c3tUXpd7xCbNYvYv/fdAW3ddw/PtiahNLk0yxJsaNl3rTy0RRBt4AHE2yt+f4CXYBDLhrXYuiMv+N0QywZQyFXHFSBP+gDBuCHnaJQUr/wszBm2CMPFt3oSm/UoCvwNmKCTBFD2BSQIDAQAB'

/**
 * DEFAULT_EXTENSION_KEY から決まる拡張 ID。
 * staging の EXTENSION_ALLOWED_ORIGINS（sota1235_terraform の terraform/google/seiton-staging）と一致させる
 */
export const DEFAULT_EXTENSION_ID = 'ooekohaokclpmkoofgilidblkdekfceb'
