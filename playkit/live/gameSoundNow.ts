// Import this once, early, in a game that can stream: it starts listening for the game's sound before any is made.
import { watchGameSound } from './gameSound';
watchGameSound();
