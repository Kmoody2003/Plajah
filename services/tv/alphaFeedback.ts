// Alpha test of the generated channels: where their feedback goes. One board in Plajah Discussions, one thread per channel.
export const ALPHA_BOARD_NAME = 'TV Alpha Feedback';
export const ALPHA_BOARD_SLUG = 'tv-alpha-feedback';
export const ALPHA_SCOPE = 'Plajah Academia';

/** the address behind a channel's QR code; always the public site, since a TV or desktop app has no address a phone can open */
export const feedbackUrl = (channelNumber: string) => `https://plajah.com/?discuss=${ALPHA_BOARD_SLUG}&ch=${encodeURIComponent(channelNumber)}`;

/** the thread for a channel: its title carries the channel number, e.g. "8.5 Plajah Toddler: tell us what you think" */
export const isChannelThread = (title: string, channelNumber: string) =>
  new RegExp(`(^|[^0-9.])${channelNumber.replace('.', '\\.')}([^0-9]|$)`).test(title);
