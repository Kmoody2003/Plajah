// The embedding model (spec §8.3): BAAI bge-small-en-v1.5, MIT licensed, 384 dimensions, English only.
// The desktop lane (spec 6.1) should use the same model so vectors can be shared between lanes.
export const EMBED_MODEL_REPO = 'Xenova/bge-small-en-v1.5';
export const EMBED_MODEL_ID = 'bge-small-en-v1.5/q8';
export const EMBED_DOWNLOAD_LABEL = 'about 35 MB, once';
/** bge asks for this in front of a search query, not in front of passages. */
export const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';
