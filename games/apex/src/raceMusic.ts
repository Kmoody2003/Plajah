export function racePlaylist(last = '', random = Math.random) {
  let remaining: string[] = [];
  let catalog = '';
  return (tracks: { file: string }[]) => {
    const key = JSON.stringify(tracks);
    if (!remaining.length || key !== catalog) {
      catalog = key;
      remaining = tracks.map(t => t.file);
    }
    const choices = remaining.length > 1 ? remaining.filter(f => f !== last) : remaining;
    if (!choices.length) return undefined;
    last = choices[Math.floor(random() * choices.length)];
    remaining.splice(remaining.indexOf(last), 1);
    return last;
  };
}
