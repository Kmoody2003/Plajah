export type PostLoginRoutingInput = {
  isTV: boolean;
  isMobileDevice: boolean;
  shellNextEnabled: boolean;
};

// Plajah Social is the main street (12-05): every signed-in phone and desktop lands on the feed.
// TV keeps its lean-back home; Front Row, Chora and the rest are one tap away from Social.
export function resolvePostLoginDefaultView({
  isTV,
}: PostLoginRoutingInput): 'FEED' | 'DASHBOARD' {
  if (isTV) return 'DASHBOARD';
  return 'FEED';
}
