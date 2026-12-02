// Shop toolsets (sheet metal, steel frames, duct, drawings), motion (machine axes, sliders), parts and fab (Fab Check,
// Fab Package), the SHOP workspace (the shop floor and its machines) and the TAKEOFF workspace (a takeoff rebuilt in 3D
// over its sheet, and checked), the RENDER workspace (the design set up as a picture: Scene Settings, Capture Image)
// and the SIMULATION workspace (a frame study: supports, loads, Solve, results) register their commands, tabs and
// feature resolvers here.
import { registerSheetMetal } from './sheet/index.js';
import { registerFrameTools } from './frames/index.js';
import { registerDuctTools } from './duct/index.js';
import { registerDrawingTools } from './drawings/index.js';
import { registerMotion } from './motion/index.js';
import { registerParts } from './parts/index.js';
import { registerFab } from './fab/index.js';
import { registerShopTools } from './shop/index.js';
import { registerTakeoffTools } from './takeoff/index.js';
import { registerBuildingTools } from './building/ui.js';
import { registerRenderTools } from './render/index.js';
import { registerSimTools } from './sim/index.js';
import { registerBrain } from './ai/index.js';
// --- 0.113.0 c114i --- file formats: IGES / BREP / STEP assemblies, meshes (commands/fileformats.js)
import { registerFileFormats } from './commands/fileformats.js';
// --- 0.113.0 c115a --- scripts and add-ins (UTILITIES > ADD-INS)
import { registerScripting } from './scripting/index.js';
// --- 0.113.0 c115r ---
import { registerRenderExtras } from './render/finalTools.js';
import { registerAnimation } from './anim/index.js';
// --- 0.116.0 c116n --- the CUT workspace (parts nested on sheets, the cutting tables' programs)
import { registerCutTools } from './cut/index.js';
// --- end 0.116.0 c116n ---
import { registerGenTools } from './gen/index.js'; // --- 0.113.0 c117g ---
import { registerSurfaceTools } from './surface/index.js'; // 0.113.0 c118f
import { registerForm } from './form/index.js'; // 0.113.0 c119t: FORM mode
// --- c120m --- the MESH tools (commands/meshtools.js) and the PRINT workspace (src/print)
import { registerMeshTools } from './commands/meshtools.js';
import { registerPrintTools } from './print/index.js';
// --- end c120m ---
// --- c121c --- the MANUFACTURE workspace (milling and turning: setups, toolpaths, simulation, posts)
import { registerCamTools } from './cam/index.js';
// --- end c121c ---

export function registerToolsets(app) {
  registerSheetMetal(app);
  registerSurfaceTools(app); // 0.113.0 c118f: SURFACE right after SOLID (before SHEET METAL)
  registerFrameTools(app);
  registerDuctTools(app);
  registerDrawingTools(app);
  registerMotion(app);
  registerParts(app);
  registerFab(app);
  registerShopTools(app);
  registerCutTools(app);        // 0.116.0 c116n: CUT sits right after SHOP in the workspace menu
  registerPrintTools(app);      // --- c120m --- PRINT sits right after CUT
  registerCamTools(app);        // c121c: MANUFACTURE right after PRINT (0.117.0 m117)
  registerTakeoffTools(app);
  registerBuildingTools(app);   // BUILDING sits right after TAKEOFF in the workspace menu
  registerRenderTools(app);
  registerSimTools(app);
  // --- 0.113.0 c115r --- scene lights, decals, final renders; the ANIMATION workspace (after RENDER, before SIMULATION)
  registerRenderExtras(app);
  registerAnimation(app);
  registerGenTools(app); // --- 0.113.0 c117g --- GENERATIVE DESIGN right after SIMULATION
  registerForm(app); // 0.113.0 c119t
  registerBrain(app); // after the toolsets: its button goes in DESIGN's UTILITIES and TAKEOFF's CHECK
  registerFileFormats(app); // --- 0.113.0 c114i --- (its MESH tab sits after DUCT)
  registerMeshTools(app); // --- c120m --- after the file formats: its PREPARE and MODIFY rows go in their MESH tab
  registerScripting(app); // --- 0.113.0 c115a --- after the brain: ADD-INS goes last in UTILITIES
}
