export interface TasteVector { genres: Record<string, number>; artists: Record<string, number>; loved: string[]; disliked: string[]; count: number }
export async function getTasteVector(): Promise<TasteVector> { return { genres: { 'R&B/Soul': 3, 'Hip-Hop/Rap': 2 }, artists: {}, loved: [], disliked: [], count: 5 }; }
