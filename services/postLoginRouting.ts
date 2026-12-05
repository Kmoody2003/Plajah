export type PostLoginRoutingInput = {
  isTV: boolean;
  isMobileDevice: boolean;
  shellNextEnabled: boolean;
};

export type PostLoginDefaultView = 'USER_PROFILE' | 'DASHBOARD' | 'FEED';

/**
 * Where a signed-in visit lands when it has nowhere else to go (no deep link, no resumed
 * view, no door/portal sign-in). Phones and the web open on Plajah Social: a feed is the
 * paradigm people already know, and it surfaces the rest of Plajah (Chora, Reello, Lorea…)
 * as posts instead of dropping a newcomer onto the all-homes dashboard. TV keeps its
 * lean-back home; the New UX shell keeps its profile landing on desktop.
 */
export function resolvePostLoginDefaultView({
  isTV,
  isMobileDevice,
  shellNextEnabled,
}: PostLoginRoutingInput): PostLoginDefaultView {
  if (isTV) return 'DASHBOARD';
  if (isMobileDevice) return 'FEED';
  if (shellNextEnabled) return 'USER_PROFILE';
  return 'FEED';
}
