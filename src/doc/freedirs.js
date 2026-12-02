// The six directions a free part's axis (Insert Part, Insert McMaster-Carr Part) or a free frame member (Insert Frame) runs
// (0.107.0). Pure: the resolvers and the dialogs share it.
const DIRS = { '+X': [1, 0, 0], '-X': [-1, 0, 0], '+Y': [0, 1, 0], '-Y': [0, -1, 0], '+Z': [0, 0, 1], '-Z': [0, 0, -1] };
/** The unit vector of "+Z", "-X"..., or null. */
export const dirVec = (name) => (Object.hasOwn(DIRS, name) ? DIRS[name] : null);
