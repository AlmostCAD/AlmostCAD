// Move/Copy's five move types: on bodies and components (src/commands/move.js) and on sketch objects
// (src/sketch/movecopy.js) - one list, so both dialogs show the same row.
export const MOVE_TYPES = [
  { value: 'free', label: 'Free Move', icon: 'move-free' },
  { value: 'translate', label: 'Translate', icon: 'move-translate' },
  { value: 'rotate', label: 'Rotate', icon: 'move-rotate' },
  { value: 'p2p', label: 'Point to Point', icon: 'move-p2p' },
  { value: 'p2pos', label: 'Point to Position', icon: 'move-p2pos' },
];
