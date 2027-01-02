import type { Category } from "./types";

/**
 * Niche presets for the Madsun Factory ERP demo.
 * Ek hi demo software hai — niche badalna matlab sirf ye preset badalna.
 * Forging default hai (lib/seed-forging.ts); baaki demo dene se pehle
 * Sidebar mein niche chun kar "Reset demo" dabao, ya DEMO_NICHE env set karo.
 * Saara data dummy hai — kisi asli factory ka naam/GST/data nahi.
 */
export type PresetId = "auto-parts" | "cycle-parts" | "fasteners";
export type NicheId = "forging" | PresetId;
export const PRESET_IDS: PresetId[] = ["auto-parts", "cycle-parts", "fasteners"];
export const NICHE_IDS: NicheId[] = ["forging", ...PRESET_IDS];
export const NICHE_LABEL: Record<NicheId, string> = {
  "forging": "Forging",
  "auto-parts": "Auto Parts",
  "cycle-parts": "Cycle Parts",
  "fasteners": "Fasteners",
};
export function isNicheId(v: unknown): v is NicheId {
  return NICHE_IDS.includes(v as NicheId);
}
export function defaultNiche(): NicheId {
  const v = process.env.NEXT_PUBLIC_DEMO_NICHE || process.env.DEMO_NICHE;
  return isNicheId(v) ? v : "forging";
}

/** [code, name, category, unit, rate, openingStock, reorderLevel] */
export type PresetItem = [string, string, Category, string, number, number, number];

export interface NichePreset {
  id: NicheId;
  label: string;
  firmName: string;
  firmAddress: string;
  tagline: string;
  items: PresetItem[];
  suppliers: [string, string][]; // [name, area]
  customers: [string, string][];
  jobs: [string, string][]; // [job name, customer index as string]
  jobWorkers: [string, string][]; // [party, kaam]
  rejectFault: string;
  /** Factory Board ke liye: machine, operator aur production stage ke naam. */
  machines: string[]; operators: string[]; stages: string[];
  /** Piece-rate ka base ₹/piece (demo) — operator hisaab isi se banta hai. */
  pieceRateBase: number;
}

const R = "Raw Material" as Category, B = "Bought-Out" as Category,
  C = "Consumable" as Category, S = "Semi-Finished" as Category,
  F = "Finished Good" as Category;

export const NICHE_PRESETS: Record<PresetId, NichePreset> = {
  "auto-parts": {
    id: "auto-parts", label: "Auto Parts",
    firmName: "Sharma Auto Components (Demo)",
    firmAddress: "Plot 42, Focal Point Phase 5, Ludhiana 141010 (Demo)",
    tagline: "Auto parts factory · Store, purchase & job-work control",
    rejectFault: "Shaft diameter out of tolerance — does not match drawing size",
    items: [
      ["EN8-RB-32", "EN8 Round Bar 32mm", R, "Kg", 78, 2400, 800],
      ["EN8-RB-50", "EN8 Round Bar 50mm", R, "Kg", 76, 1800, 600],
      ["MS-SHEET-3MM", "MS Sheet 3mm", R, "Kg", 72, 950, 400],
      ["CI-CAST-BLANK", "CI Casting Blank (Gear Housing)", R, "Nos", 420, 180, 120],
      ["AL-INGOT", "Aluminium Ingot LM6", R, "Kg", 265, 320, 150],
      ["SS-ROD-12", "SS Rod 12mm", R, "Kg", 310, 140, 60],
      ["BRASS-ROD", "Brass Rod 20mm", R, "Kg", 540, 90, 40],
      ["CR-COIL-1.5", "CR Coil 1.5mm", R, "Kg", 84, 1100, 500],
      ["FORGE-BLANK-AXLE", "Forging Blank — Axle Shaft", R, "Nos", 680, 260, 100],
      ["PIPE-ERW-40", "ERW Pipe 40mm", R, "Kg", 68, 700, 300],
      ["BEARING-6208", "Ball Bearing 6208", B, "Nos", 850, 46, 20],
      ["BEARING-6305", "Ball Bearing 6305", B, "Nos", 620, 18, 25],
      ["SEAL-TC-40", "Oil Seal TC 40x62x8", B, "Nos", 180, 140, 60],
      ["CIRCLIP-EXT-40", "External Circlip 40mm", B, "Nos", 12, 900, 400],
      ["NUT-M12-LOCK", "Lock Nut M12", B, "Nos", 22, 1500, 600],
      ["BOLT-M10X40", "Hex Bolt M10x40", B, "Nos", 18, 2200, 800],
      ["WASHER-SPRING", "Spring Washer M10", B, "Nos", 4, 3000, 1200],
      ["GREASE-EP2", "Grease EP2 (18kg Bucket)", B, "Nos", 3400, 6, 4],
      ["PAINT-BLACK", "Black Enamel Paint 20L", B, "Nos", 2900, 9, 5],
      ["PACK-BOX-M", "Corrugated Box Medium", B, "Nos", 38, 650, 300],
      ["CUT-OIL", "Cutting Oil 20L", C, "Nos", 2600, 11, 6],
      ["INSERT-CNMG", "Carbide Insert CNMG 1204", C, "Nos", 340, 85, 40],
      ["GRIND-WHEEL", "Grinding Wheel 200mm", C, "Nos", 480, 14, 16],
      ["WELD-ROD-E6013", "Welding Rod E6013 (Box)", C, "Box", 650, 22, 15],
      ["GLOVES-LEATHER", "Leather Hand Gloves", C, "Pair", 220, 60, 25],
      ["EMERY-120", "Emery Cloth 120 Grit", C, "Nos", 45, 180, 80],
      ["TAP-M12", "Hand Tap Set M12", C, "Set", 720, 7, 4],
      ["DRILL-10.5", "HSS Drill 10.5mm", C, "Nos", 290, 24, 12],
      ["SHAFT-MACHINED", "Axle Shaft (Machined)", S, "Nos", 1450, 95, 40],
      ["GEAR-BLANK-CUT", "Gear Blank (Hobbed)", S, "Nos", 860, 130, 60],
      ["HUB-TURNED", "Wheel Hub (Turned)", S, "Nos", 640, 75, 35],
      ["BRACKET-WELDED", "Mounting Bracket (Welded)", S, "Nos", 310, 210, 90],
      ["FLANGE-DRILLED", "Flange (Drilled & Faced)", S, "Nos", 520, 88, 40],
      ["AXLE-ASSY", "Rear Axle Assembly", F, "Nos", 18500, 14, 0],
      ["GEARBOX-HOUSING", "Gearbox Housing Finished", F, "Nos", 9200, 9, 0],
      ["HUB-ASSY", "Wheel Hub Assembly", F, "Nos", 3400, 26, 0],
      ["BRACKET-KIT", "Bracket Kit (Set of 4)", F, "Set", 1650, 40, 0],
      ["PROP-SHAFT", "Propeller Shaft Complete", F, "Nos", 7800, 7, 0],
      ["STEERING-ARM", "Steering Arm Forged & Machined", F, "Nos", 1150, 58, 0],
      ["KINGPIN-KIT", "King Pin Kit", F, "Set", 980, 72, 0],
      ["UJOINT-CROSS", "Universal Joint Cross", F, "Nos", 760, 110, 0],
      ["CLUTCH-PLATE", "Clutch Plate Assembly", F, "Nos", 2100, 33, 0],
      ["BRAKE-DRUM", "Brake Drum Machined", F, "Nos", 1350, 47, 0],
      ["LEAF-SPRING", "Leaf Spring Assembly", F, "Nos", 4200, 16, 0],
      ["SHACKLE-PIN", "Shackle Pin with Bush", F, "Nos", 340, 190, 0],
    ],
    suppliers: [
      ["Punjab Steel Traders", "Focal Point, Ludhiana"],
      ["Gill Road Hardware Co.", "Gill Road, Ludhiana"],
      ["National Bearing House", "Millerganj, Ludhiana"],
      ["Sahnewal Castings (Demo)", "Sahnewal, Ludhiana"],
      ["Kalsi Tooling Supplies", "Industrial Area A, Ludhiana"],
      ["Rajdhani Metals", "Dhandari Kalan, Ludhiana"],
      ["Bright Paints & Chemicals", "Focal Point Phase 7, Ludhiana"],
      ["Packwell Industries (Demo)", "Jugiana, Ludhiana"],
    ],
    customers: [
      ["Demo Motors Components Ltd.", "Focal Point Phase 7, Ludhiana"],
      ["Tractor Parts Distributors (Demo)", "Transport Nagar, Ludhiana"],
      ["Highway Auto Spares (Demo)", "GT Road, Ludhiana"],
      ["Punjab Agro Implements (Demo)", "Mandi Gobindgarh"],
      ["City Bus Body Works (Demo)", "Sahnewal, Ludhiana"],
    ],
    jobs: [
      ["Rear Axle Assembly — Order 240 pcs", "0"],
      ["Gearbox Housing — Monthly Schedule", "0"],
      ["Wheel Hub Assembly — Export Packing", "2"],
      ["Propeller Shaft — Urgent Order", "3"],
      ["Brake Drum Machining — Batch 500", "1"],
      ["King Pin Kit — Dealer Order", "2"],
      ["Leaf Spring — New Model Trial", "4"],
      ["Steering Arm — Repeat Order", "1"],
    ],
    jobWorkers: [
      ["Demo Zinc Plating Works", "Zinc plating"],
      ["Heat Treatment Co. (Demo)", "Hardening / tempering"],
      ["Precision Grinding Works (Demo)", "Cylindrical grinding"],
      ["Blackodising Unit (Demo)", "Black oxide coating"],
    ],
    machines: ["CNC Turning-1", "CNC Turning-2", "Milling M-3", "Drilling D-2", "Grinding G-1", "Assembly Line"],
    operators: ["Ramesh Kumar", "Suresh Pal", "Vikram Singh", "Anil Kumar", "Deepak Raj", "Mohan Lal"],
    stages: ["Cutting", "Turning", "Milling", "Drilling", "Heat Treatment (Outsourced)", "Grinding", "Assembly", "Final QC", "Packing"],
    pieceRateBase: 2.5,
  },
  "cycle-parts": {
    id: "cycle-parts", label: "Cycle Parts",
    firmName: "Gill Cycle Components (Demo)",
    firmAddress: "Plot 18, Industrial Area B, Ludhiana 141003 (Demo)",
    tagline: "Cycle parts factory · Store, purchase & job-work control",
    rejectFault: "Rim joint weld crack — caught in QC",
    items: [
      ["CR-STRIP-2MM", "CR Strip 2mm (Rim ke liye)", R, "Kg", 82, 2600, 900],
      ["MS-WIRE-3.2", "MS Wire 3.2mm (Spoke)", R, "Kg", 74, 850, 350],
      ["MS-TUBE-28", "MS Tube 28mm (Frame)", R, "Kg", 79, 1400, 500],
      ["AL-TUBE-6061", "Aluminium Tube 6061", R, "Kg", 340, 210, 90],
      ["STEEL-BALL-5MM", "Steel Ball 5mm", R, "Kg", 420, 65, 30],
      ["RUBBER-COMP", "Rubber Compound (Tyre/Tube)", R, "Kg", 145, 480, 200],
      ["CHAIN-STRIP", "Chain Side Plate Strip", R, "Kg", 96, 620, 250],
      ["CR-COIL-1MM", "CR Coil 1mm (Mudguard)", R, "Kg", 84, 900, 400],
      ["SPOKE-NIPPLE", "Spoke Nipple Brass", B, "Nos", 3, 42000, 15000],
      ["BALL-BEARING-CYCLE", "Cycle Ball Bearing Set", B, "Set", 95, 420, 180],
      ["FREEWHEEL-18T", "Freewheel 18T", B, "Nos", 145, 260, 120],
      ["CHAIN-1/2", "Bicycle Chain 1/2 inch", B, "Nos", 185, 340, 150],
      ["PEDAL-PAIR", "Pedal Pair with Reflector", B, "Pair", 165, 290, 130],
      ["SADDLE-STD", "Saddle Standard", B, "Nos", 240, 175, 80],
      ["HANDLE-GRIP", "Handle Grip Pair", B, "Pair", 55, 800, 350],
      ["BRAKE-LEVER", "Brake Lever Pair", B, "Pair", 120, 310, 140],
      ["BELL-STEEL", "Steel Bell", B, "Nos", 68, 450, 200],
      ["REFLECTOR-SET", "Reflector Set", B, "Set", 28, 1200, 500],
      ["PAINT-ENAMEL", "Enamel Paint 20L (Assorted)", B, "Nos", 2750, 8, 5],
      ["PACK-BOX-CYCLE", "Cycle Packing Box", B, "Nos", 95, 380, 180],
      ["CUT-OIL", "Cutting Oil 20L", C, "Nos", 2600, 9, 6],
      ["WELD-WIRE-CO2", "CO2 Welding Wire 15kg", C, "Nos", 1650, 13, 8],
      ["GRIND-WHEEL", "Grinding Wheel 200mm", C, "Nos", 480, 12, 14],
      ["GLOVES-LEATHER", "Leather Hand Gloves", C, "Pair", 220, 55, 25],
      ["POLISH-COMP", "Polishing Compound Bar", C, "Nos", 310, 26, 12],
      ["EMERY-180", "Emery Cloth 180 Grit", C, "Nos", 42, 220, 90],
      ["RIM-28-ROLLED", "Rim 28 inch (Rolled, Unplated)", S, "Nos", 215, 640, 300],
      ["FRAME-WELDED", "Frame 22 inch (Welded, Unpainted)", S, "Nos", 890, 120, 60],
      ["FORK-BENT", "Front Fork (Bent, Unpainted)", S, "Nos", 340, 210, 100],
      ["HANDLE-BAR-BENT", "Handle Bar (Bent)", S, "Nos", 175, 380, 170],
      ["MUDGUARD-PRESSED", "Mudguard Set (Pressed)", S, "Set", 145, 520, 240],
      ["CRANK-ARM", "Crank Arm Forged", S, "Nos", 260, 300, 140],
      ["RIM-28-CHROME", "Rim 28 inch Chrome Plated", F, "Nos", 340, 480, 0],
      ["FRAME-22-PAINTED", "Frame 22 inch Painted", F, "Nos", 1450, 85, 0],
      ["WHEEL-ASSY-28", "Wheel Assembly 28 inch Complete", F, "Nos", 980, 140, 0],
      ["FORK-CHROME", "Front Fork Chrome", F, "Nos", 520, 165, 0],
      ["HANDLE-BAR-CHROME", "Handle Bar Chrome", F, "Nos", 290, 240, 0],
      ["CARRIER-REAR", "Rear Carrier Heavy", F, "Nos", 380, 190, 0],
      ["STAND-SIDE", "Side Stand with Spring", F, "Nos", 155, 620, 0],
      ["CHAIN-COVER", "Chain Cover Painted", F, "Nos", 210, 350, 0],
      ["MUDGUARD-SET-CHR", "Mudguard Set Chrome", F, "Set", 265, 410, 0],
      ["CRANK-SET", "Crank Set Complete", F, "Set", 640, 95, 0],
      ["HUB-FRONT", "Front Hub Assembly", F, "Nos", 230, 280, 0],
      ["HUB-REAR", "Rear Hub Assembly", F, "Nos", 310, 230, 0],
    ],
    suppliers: [
      ["Punjab Steel Traders", "Focal Point, Ludhiana"],
      ["Cycle Market Hardware (Demo)", "Gill Road, Ludhiana"],
      ["National Bearing House", "Millerganj, Ludhiana"],
      ["Rajdhani Metals", "Dhandari Kalan, Ludhiana"],
      ["Bright Paints & Chemicals", "Focal Point Phase 7, Ludhiana"],
      ["Rubber House Ludhiana (Demo)", "Industrial Area A, Ludhiana"],
      ["Kalsi Tooling Supplies", "Industrial Area A, Ludhiana"],
      ["Packwell Industries (Demo)", "Jugiana, Ludhiana"],
    ],
    customers: [
      ["Demo Cycle Industries Ltd.", "Focal Point Phase 6, Ludhiana"],
      ["Punjab Cycle Distributors (Demo)", "Cycle Market, Ludhiana"],
      ["Export House Cycles (Demo)", "Sahnewal, Ludhiana"],
      ["City Cycle Stores Chain (Demo)", "Model Town, Ludhiana"],
      ["Agro & Cycle Traders (Demo)", "Moga Road, Ludhiana"],
    ],
    jobs: [
      ["Rim 28 Chrome — Order 5000 pcs", "0"],
      ["Frame 22 Painted — Monthly Schedule", "0"],
      ["Wheel Assembly — Export Order", "2"],
      ["Mudguard Set — Dealer Order", "1"],
      ["Carrier Heavy — Repeat Order", "3"],
      ["Crank Set — New Model", "0"],
      ["Handle Bar Chrome — Batch 2000", "1"],
      ["Chain Cover — Seasonal Order", "4"],
    ],
    jobWorkers: [
      ["Demo Chrome Plating Works", "Chrome plating"],
      ["Nickel Plating Unit (Demo)", "Nickel plating"],
      ["Powder Coating Co. (Demo)", "Powder coating"],
      ["Polishing Works (Demo)", "Buffing / polishing"],
    ],
    machines: ["Rim Rolling R-1", "Spoke Threading S-2", "Frame Welding W-1", "Tube Bending B-1", "Press P-3", "Paint Shop"],
    operators: ["Gurpreet Singh", "Balwinder Singh", "Harjeet Singh", "Raj Kumar", "Sunil Kumar", "Pawan Kumar"],
    stages: ["Rolling", "Welding", "Bending", "Chrome Plating (Outsourced)", "Painting", "Assembly", "Final QC", "Packing"],
    pieceRateBase: 3.5,
  },
  "fasteners": {
    id: "fasteners", label: "Fasteners",
    firmName: "Khalsa Fasteners (Demo)",
    firmAddress: "Plot 7, Dhandari Kalan, Ludhiana 141014 (Demo)",
    tagline: "Fasteners factory · Store, purchase & job-work control",
    rejectFault: "Thread gauge fail — nut does not run freely on the bolt",
    items: [
      ["WR-1008-5.5", "Wire Rod 1008 — 5.5mm", R, "Kg", 62, 8200, 3000],
      ["WR-1018-8MM", "Wire Rod 1018 — 8mm", R, "Kg", 64, 6400, 2500],
      ["WR-10B21-10MM", "Wire Rod 10B21 — 10mm", R, "Kg", 71, 3900, 1500],
      ["WR-SS304-6MM", "SS 304 Wire 6mm", R, "Kg", 285, 420, 180],
      ["HEX-BAR-17", "Hex Bar 17mm A/F", R, "Kg", 78, 1100, 450],
      ["MS-ROD-12", "MS Round Bar 12mm", R, "Kg", 66, 1700, 700],
      ["ZINC-INGOT", "Zinc Ingot (Plating)", R, "Kg", 295, 260, 120],
      ["PHOS-CHEM", "Phosphating Chemical 25L", R, "Nos", 2400, 7, 5],
      ["DIE-HEADING-M10", "Heading Die M10 (Carbide)", B, "Nos", 4800, 5, 3],
      ["PUNCH-HEADING", "Heading Punch Set", B, "Set", 3200, 4, 6],
      ["THREAD-ROLL-DIE", "Thread Rolling Die M12", B, "Nos", 5600, 3, 2],
      ["WASHER-PLAIN-M10", "Plain Washer M10 (Bought)", B, "Kg", 95, 380, 160],
      ["SPRING-WASHER-M12", "Spring Washer M12", B, "Kg", 115, 240, 100],
      ["NYLOCK-NUT-M8", "Nylock Nut M8", B, "Nos", 9, 8500, 3500],
      ["PACK-BAG-25KG", "HDPE Bag 25kg Printed", B, "Nos", 32, 900, 400],
      ["PACK-BOX-10KG", "Carton Box 10kg", B, "Nos", 46, 620, 280],
      ["LABEL-ROLL", "Barcode Label Roll", B, "Nos", 380, 18, 8],
      ["RUST-OIL", "Rust Preventive Oil 20L", B, "Nos", 2100, 6, 4],
      ["DRAW-LUBE", "Wire Drawing Lubricant 25kg", C, "Nos", 1850, 9, 5],
      ["QUENCH-OIL", "Quenching Oil 210L Drum", C, "Nos", 18500, 2, 2],
      ["GLOVES-LEATHER", "Leather Hand Gloves", C, "Pair", 220, 70, 30],
      ["GRIND-WHEEL", "Grinding Wheel 200mm", C, "Nos", 480, 11, 12],
      ["CUT-OIL", "Cutting Oil 20L", C, "Nos", 2600, 8, 6],
      ["EMERY-120", "Emery Cloth 120 Grit", C, "Nos", 45, 160, 70],
      ["BOLT-BLANK-M10", "Bolt Blank M10 (Headed, Unthreaded)", S, "Kg", 88, 1250, 500],
      ["NUT-BLANK-M12", "Nut Blank M12 (Tapping Baaki)", S, "Kg", 92, 980, 400],
      ["STUD-BLANK", "Stud Blank (Cut, Unthreaded)", S, "Kg", 84, 640, 280],
      ["SCREW-BLANK-6MM", "Screw Blank 6mm (Headed)", S, "Kg", 90, 520, 220],
      ["WASHER-PRESSED", "Washer Pressed (Unplated)", S, "Kg", 86, 430, 180],
      ["HEX-BOLT-M10X50", "Hex Bolt M10x50 Zinc Plated", F, "Kg", 118, 1450, 0],
      ["HEX-BOLT-M12X60", "Hex Bolt M12x60 HT 8.8", F, "Kg", 132, 980, 0],
      ["HEX-NUT-M10", "Hex Nut M10 Zinc", F, "Kg", 112, 860, 0],
      ["HEX-NUT-M12-HT", "Hex Nut M12 HT", F, "Kg", 126, 720, 0],
      ["STUD-M12X100", "Stud M12x100", F, "Nos", 38, 2400, 0],
      ["CSK-SCREW-6X40", "CSK Screw 6x40", F, "Kg", 148, 310, 0],
      ["SELF-TAP-8X1", "Self Tapping Screw 8x1 inch", F, "Kg", 165, 275, 0],
      ["ANCHOR-BOLT-M16", "Anchor Bolt M16x200", F, "Nos", 95, 640, 0],
      ["U-BOLT-3IN", "U-Bolt 3 inch with Nuts", F, "Set", 145, 380, 0],
      ["FOUNDATION-BOLT", "Foundation Bolt M20", F, "Nos", 210, 290, 0],
      ["FLANGE-BOLT-M8", "Flange Bolt M8x25", F, "Kg", 138, 540, 0],
      ["WING-NUT-M6", "Wing Nut M6", F, "Kg", 175, 190, 0],
      ["DOME-NUT-M10", "Dome Nut M10 Chrome", F, "Nos", 24, 1600, 0],
      ["RIVET-5MM", "Solid Rivet 5mm", F, "Kg", 105, 350, 0],
      ["COTTER-PIN", "Cotter Pin Assorted", F, "Kg", 128, 220, 0],
    ],
    suppliers: [
      ["Punjab Steel Traders", "Focal Point, Ludhiana"],
      ["Wire Rod Depot (Demo)", "Dhandari Kalan, Ludhiana"],
      ["Gill Road Hardware Co.", "Gill Road, Ludhiana"],
      ["Die & Tool House (Demo)", "Industrial Area B, Ludhiana"],
      ["Chemical Corner (Demo)", "Focal Point Phase 7, Ludhiana"],
      ["Rajdhani Metals", "Dhandari Kalan, Ludhiana"],
      ["Kalsi Tooling Supplies", "Industrial Area A, Ludhiana"],
      ["Packwell Industries (Demo)", "Jugiana, Ludhiana"],
    ],
    customers: [
      ["Demo Auto Components Ltd.", "Focal Point Phase 5, Ludhiana"],
      ["Building Hardware Distributors (Demo)", "Transport Nagar, Ludhiana"],
      ["Tractor Parts Traders (Demo)", "Gill Road, Ludhiana"],
      ["Export Fasteners House (Demo)", "Sahnewal, Ludhiana"],
      ["Furniture Fittings Co. (Demo)", "Industrial Area A, Ludhiana"],
    ],
    jobs: [
      ["Hex Bolt M10x50 — Order 5 Ton", "0"],
      ["HT Bolt M12 — Monthly Schedule", "0"],
      ["Anchor Bolt — Construction Order", "1"],
      ["Stud M12 — Export Packing", "3"],
      ["CSK Screw — Furniture Order", "4"],
      ["U-Bolt Set — Dealer Order", "2"],
      ["Foundation Bolt — Project Order", "1"],
      ["Flange Bolt — Repeat Order", "0"],
    ],
    jobWorkers: [
      ["Demo Zinc Plating Works", "Zinc plating"],
      ["Heat Treatment Co. (Demo)", "Hardening / tempering"],
      ["Hot Dip Galvanising (Demo)", "Galvanising"],
      ["Blackodising Unit (Demo)", "Black oxide coating"],
    ],
    machines: ["Heading H-1", "Heading H-2", "Thread Rolling T-1", "Nut Tapping N-1", "Washer Press P-2", "Sorting & Packing"],
    operators: ["Jaswinder Singh", "Kuldeep Singh", "Manpreet Singh", "Ravi Kumar", "Amit Kumar", "Naresh Kumar"],
    stages: ["Wire Drawing", "Heading", "Thread Rolling", "Tapping", "Heat Treatment (Outsourced)", "Zinc Plating (Outsourced)", "Sorting / QC", "Packing"],
    pieceRateBase: 1.8,
  },
};
