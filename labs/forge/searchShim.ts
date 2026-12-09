// Lab stand-in for services/searchUsersSafe: two made-up people.
const PEOPLE = [
  { uid: 'lab-member', displayName: 'Sample Member', username: 'sample' },
  { uid: 'lab-friend', displayName: 'Sample Friend', username: 'friend' },
];
export async function searchUsersSafe(term: string): Promise<any[]> {
  return PEOPLE.filter((p) => p.displayName.toLowerCase().includes(term.toLowerCase()));
}
