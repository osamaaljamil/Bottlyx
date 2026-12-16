(function (global) {
  'use strict';

  var FACTORY_SCENARIOS = {
    automotive: {
      id: 'automotive',
      label: 'Automotive Stamping & CNC (5 Stn)',
      bnAvailableSec: 27000,
      shiftDemand: 320,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 45, changeoverMin: 25, idealCycleMin: 1.2, totalUnits: 260, defects: 14 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Stamping Press,1.15,18,15,3,Die Jam & Tooling Setup',
        'S2 CNC Drilling,1.55,22,10,5,Spindle Tool Breakage & Fixture Change',
        'S3 Robotic Weld,1.20,5,0,2,Weld Tip Fouling Fault',
        'S4 Deburr & Wash,0.95,0,0,1,None',
        'S5 Final QC & Pack,1.10,0,0,3,None'
      ].join('\n'),
      toc: {
        bottleneckCapMin: 2400, operatingExpense: 9000,
        products: [
          { name: 'Bracket A', price: 100, materialCost: 40, bnMin: 17, demandCap: 80 },
          { name: 'Mount B', price: 75, materialCost: 30, bnMin: 5, demandCap: 150 },
          { name: 'Housing C', price: 60, materialCost: 20, bnMin: 8, demandCap: 100 }
        ]
      },
      vsm: {
        dailyDemand: 400, availableSecPerDay: 28800, unitCost: 350, fifoStageIndex: 1, fifoHours: 4,
        stages: [
          { name: 'Cutting', vaCycleSec: 20, wipUnits: 800 },
          { name: 'Welding', vaCycleSec: 40, wipUnits: 2000 },
          { name: 'Machining', vaCycleSec: 35, wipUnits: 400 },
          { name: 'Painting', vaCycleSec: 30, wipUnits: 400 },
          { name: 'Assembly', vaCycleSec: 45, wipUnits: 400 }
        ]
      },
      fmea: [
        { station: 'S2 CNC Drilling', mode: 'Spindle Tool Breakage', severity: 9, occurrence: 6, detection: 5, action: 'Tool-life counter & vibration alarm' },
        { station: 'S1 Stamping Press', mode: 'Die Jam / Misfeed', severity: 8, occurrence: 5, detection: 4, action: 'Optical strip sensor & PM checklist' },
        { station: 'S3 Robotic Weld', mode: 'Weld Tip Fouling', severity: 7, occurrence: 4, detection: 5, action: 'Auto tip-dress every 150 cycles' },
        { station: 'S5 Final QC & Pack', mode: 'Label Misalignment', severity: 3, occurrence: 4, detection: 3, action: 'Vision barcode verifier' }
      ],
      spc: { lsl: 9.90, usl: 10.10, valuesText: '10.00, 10.02, 9.99, 10.01, 10.00, 10.03, 9.98, 10.01, 10.02, 9.99' },
      forecast: { demandsText: '380, 395, 410, 405, 425, 440, 435, 455', alpha: 0.3, beta: 0.2, horizon: 3 },
      safetyStock: { avgDemand: 400, stdDemand: 30, avgLeadTime: 4, stdLeadTime: 0.5, serviceLevelPct: 95 },
      damage: { marginPerUnit: 60, scrapCostPerUnit: 40, overheadPerHour: 250, shiftsPerYear: 500 },
      rca: {
        d2: 'Stamped bracket flange distortion > 0.3 mm on S1 Press (Line A only).',
        d3: '100% go/no-go fixture gauge check before S2 CNC; quarantine suspect lot.',
        d5: 'Root cause: worn die guide pin. Poka-Yoke: optical strip-alignment sensor + PM pin replacement.'
      }
    },

    rmg: {
      id: 'rmg',
      label: 'RMG Garment Sewing (8 Stn · Dhaka)',
      bnAvailableSec: 28800,
      shiftDemand: 720,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 34, changeoverMin: 28, idealCycleMin: 0.55, totalUnits: 640, defects: 26 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Cutting & Bundling,0.47,4,8,2,Marker Alignment',
        'S2 Collar Prep,0.57,5,4,3,Needle Breakage',
        'S3 Shoulder Join,0.52,3,2,2,Thread Tension Fault',
        'S4 Sleeve Attach,0.77,12,8,9,Folder Jam & Style Changeover',
        'S5 Side Seam Overlock,0.63,6,4,5,Looper Skip & Thread Break',
        'S6 Bottom Hemming,0.55,2,2,2,Trim Guide Drift',
        'S7 Button & Bartack,0.68,2,0,2,Feeder Misfeed',
        'S8 Final Press & QC,0.58,0,0,1,None'
      ].join('\n'),
      toc: {
        bottleneckCapMin: 2400, operatingExpense: 6500,
        products: [
          { name: 'Knit Polo', price: 14, materialCost: 6.5, bnMin: 1.8, demandCap: 900 },
          { name: 'Chino Pant', price: 22, materialCost: 11.0, bnMin: 3.4, demandCap: 500 },
          { name: 'Fleece Hoodie', price: 19, materialCost: 9.0, bnMin: 2.2, demandCap: 650 }
        ]
      },
      vsm: {
        dailyDemand: 720, availableSecPerDay: 28800, unitCost: 11, fifoStageIndex: 1, fifoHours: 3,
        stages: [
          { name: 'Cutting', vaCycleSec: 28, wipUnits: 1440 },
          { name: 'Sewing', vaCycleSec: 245, wipUnits: 2880 },
          { name: 'Washing', vaCycleSec: 40, wipUnits: 720 },
          { name: 'Finishing', vaCycleSec: 35, wipUnits: 720 },
          { name: 'Packing', vaCycleSec: 22, wipUnits: 360 }
        ]
      },
      fmea: [
        { station: 'S4 Sleeve Attach', mode: 'Armhole Seam Puckering', severity: 8, occurrence: 7, detection: 5, action: 'Differential feed calibration & folder gauge' },
        { station: 'S5 Side Seam', mode: 'Skipped Overlock Stitch', severity: 8, occurrence: 5, detection: 4, action: 'Needle replacement every 8h shift' },
        { station: 'S7 Button & Bartack', mode: 'Loose Button Pull-Test Fail', severity: 9, occurrence: 3, detection: 4, action: 'Hourly 70N pull-test + tension lock' },
        { station: 'S8 Final Press', mode: 'Heat Shine Mark on Fabric', severity: 6, occurrence: 4, detection: 3, action: 'Teflon iron shoe & steam thermostat cap' }
      ],
      spc: { lsl: 11.0, usl: 13.0, valuesText: '12.1, 11.9, 12.2, 12.0, 12.4, 11.8, 12.1, 12.3, 11.9, 12.0' },
      forecast: { demandsText: '650, 680, 700, 715, 740, 730, 760, 790', alpha: 0.35, beta: 0.2, horizon: 3 },
      safetyStock: { avgDemand: 720, stdDemand: 65, avgLeadTime: 5, stdLeadTime: 0.8, serviceLevelPct: 95 },
      damage: { marginPerUnit: 7.5, scrapCostPerUnit: 6.5, overheadPerHour: 140, shiftsPerYear: 600 },
      rca: {
        d2: 'Armhole seam puckering > 2.5% on S4 Sleeve Attach during lightweight cotton run.',
        d3: '100% inline end-of-table check on sleeve bundles; rework puckered seams offline.',
        d5: 'Root cause: unbalanced differential feed dog. Poka-Yoke: preset color-coded feed dial & tension lock.'
      }
    },

    pharma: {
      id: 'pharma',
      label: 'Pharma Blister Packaging (7 Stn · GMP)',
      bnAvailableSec: 27000,
      shiftDemand: 900,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 38, changeoverMin: 42, idealCycleMin: 0.42, totalUnits: 810, defects: 18 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Thermoforming,0.37,8,12,3,PVC Roll Splice & Heating',
        'S2 Tablet Filling,0.42,6,8,4,Feeder Chute Jam',
        'S3 Vision Camera QC,0.32,2,0,1,Lens Recalibration',
        'S4 Foil Heat Sealing,0.57,14,14,6,Sealing Roller Temp Drift & Batch Clearance',
        'S5 Blister Die Cut,0.40,4,4,2,Punch Indexing Fault',
        'S6 Auto Cartoner,0.48,4,4,2,Carton Flap Jam',
        'S7 Checkweigh & Pack,0.43,0,0,0,None'
      ].join('\n'),
      toc: {
        bottleneckCapMin: 2400, operatingExpense: 18000,
        products: [
          { name: 'Cardio 50mg', price: 42, materialCost: 14, bnMin: 2.0, demandCap: 700 },
          { name: 'Antibiotic 500mg', price: 30, materialCost: 12, bnMin: 1.2, demandCap: 900 },
          { name: 'Vitamin Complex', price: 24, materialCost: 10, bnMin: 1.5, demandCap: 800 }
        ]
      },
      vsm: {
        dailyDemand: 900, availableSecPerDay: 27000, unitCost: 14, fifoStageIndex: 1, fifoHours: 2,
        stages: [
          { name: 'Granulation', vaCycleSec: 22, wipUnits: 1800 },
          { name: 'Compression', vaCycleSec: 25, wipUnits: 3600 },
          { name: 'Blister Seal', vaCycleSec: 34, wipUnits: 900 },
          { name: 'Cartoning', vaCycleSec: 29, wipUnits: 900 },
          { name: 'QA Release', vaCycleSec: 26, wipUnits: 900 }
        ]
      },
      fmea: [
        { station: 'S4 Foil Heat Sealing', mode: 'Micro-Channel Leak (Moisture Ingress)', severity: 10, occurrence: 4, detection: 5, action: 'PID dual-thermocouple interlock + vacuum dye test' },
        { station: 'S2 Tablet Filling', mode: 'Missing Tablet in Pocket', severity: 9, occurrence: 4, detection: 2, action: '100% high-speed vision camera auto-reject' },
        { station: 'S6 Auto Cartoner', mode: 'Wrong Leaflet Insertion', severity: 10, occurrence: 2, detection: 2, action: 'Pharmacode barcode scanner interlock' }
      ],
      spc: { lsl: 14.0, usl: 18.0, valuesText: '16.1, 15.9, 16.3, 16.0, 15.8, 16.2, 16.4, 15.7, 16.0, 16.1' },
      forecast: { demandsText: '820, 845, 860, 880, 875, 905, 920, 940', alpha: 0.3, beta: 0.25, horizon: 4 },
      safetyStock: { avgDemand: 900, stdDemand: 75, avgLeadTime: 6, stdLeadTime: 0.5, serviceLevelPct: 99 },
      damage: { marginPerUnit: 22, scrapCostPerUnit: 14, overheadPerHour: 420, shiftsPerYear: 500 },
      rca: {
        d2: 'Blister foil pinhole leak detected on S4 Sealing during 2nd-hour vacuum leak test.',
        d3: 'Quarantine full 2-hour pallet run; tighten roller temperature band ±2°C.',
        d5: 'Root cause: fatigued knurled roller spring. Poka-Yoke: pressure transducer PLC stop interlock.'
      }
    },

    smt: {
      id: 'smt',
      label: 'Electronics SMT PCB Line (6 Stn)',
      bnAvailableSec: 27000,
      shiftDemand: 560,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 30, changeoverMin: 35, idealCycleMin: 0.65, totalUnits: 495, defects: 11 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Solder Paste Print,0.53,5,10,2,Stencil Wipe & Paste Refill',
        'S2 3D SPI Inspect,0.40,2,0,1,False Call Reset',
        'S3 Pick & Place,0.90,15,18,4,Nozzle Vacuum Fault & Reel Splice',
        'S4 Reflow Oven,0.73,2,5,2,Thermal Profile Soak',
        'S5 AOI Optical Check,0.60,4,2,1,Lighting Calibration',
        'S6 ICT Test & Pack,0.63,2,0,1,Probe Pin Contact'
      ].join('\n'),
      toc: {
        bottleneckCapMin: 2400, operatingExpense: 24000,
        products: [
          { name: 'EV BMS Board', price: 240, materialCost: 110, bnMin: 12, demandCap: 120 },
          { name: 'IoT Sensor PCB', price: 115, materialCost: 50, bnMin: 4, demandCap: 300 },
          { name: 'Motor ECU', price: 195, materialCost: 90, bnMin: 8, demandCap: 150 }
        ]
      },
      vsm: {
        dailyDemand: 560, availableSecPerDay: 27000, unitCost: 95, fifoStageIndex: 2, fifoHours: 3,
        stages: [
          { name: 'Paste Print', vaCycleSec: 32, wipUnits: 560 },
          { name: 'SPI Check', vaCycleSec: 24, wipUnits: 280 },
          { name: 'Pick & Place', vaCycleSec: 54, wipUnits: 1680 },
          { name: 'Reflow', vaCycleSec: 44, wipUnits: 560 },
          { name: 'AOI & ICT', vaCycleSec: 74, wipUnits: 560 }
        ]
      },
      fmea: [
        { station: 'S3 Pick & Place', mode: 'Tombstoning / Misplaced 0402 Chip', severity: 8, occurrence: 5, detection: 3, action: 'Nozzle vacuum threshold check + closed-loop SPI offset' },
        { station: 'S1 Solder Paste', mode: 'Insufficient Solder Bridging', severity: 9, occurrence: 4, detection: 2, action: 'Auto underside stencil wipe every 10 boards' },
        { station: 'S4 Reflow Oven', mode: 'Cold Solder Joint (Profile Drift)', severity: 9, occurrence: 3, detection: 5, action: 'Daily KIC thermal profiler audit + zone alarm' }
      ],
      spc: { lsl: 110.0, usl: 150.0, valuesText: '129, 132, 128, 131, 130, 134, 127, 131, 133, 129' },
      forecast: { demandsText: '490, 510, 505, 530, 545, 550, 570, 585', alpha: 0.3, beta: 0.2, horizon: 3 },
      safetyStock: { avgDemand: 560, stdDemand: 48, avgLeadTime: 7, stdLeadTime: 1.0, serviceLevelPct: 98 },
      damage: { marginPerUnit: 120, scrapCostPerUnit: 85, overheadPerHour: 520, shiftsPerYear: 500 },
      rca: {
        d2: '0402 capacitor tombstoning spiked to 1.8% on S3 Pick & Place Head #4.',
        d3: 'Disable Head #4 nozzle; 100% AOI review on affected lot.',
        d5: 'Root cause: clogged vacuum filter on Head #4. Poka-Yoke: auto vacuum-decay pre-pick test.'
      }
    },

    fmcg: {
      id: 'fmcg',
      label: 'Food & Beverage Bottling (7 Stn · High-Vol)',
      bnAvailableSec: 27000,
      shiftDemand: 4800,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 40, changeoverMin: 35, idealCycleMin: 0.08, totalUnits: 4200, defects: 84 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Bottle Unscrambler,0.08,6,5,8,Bottle Tip-Over Jam',
        'S2 Air Rinser,0.07,2,0,4,Nozzle Pressure Drop',
        'S3 Rotary Filler,0.11,16,20,38,Fill Valve Seal Leak & CIP Flavor Change',
        'S4 Torque Capper,0.09,8,5,18,Cap Chute Bridge Jam',
        'S5 Sleeve Labeler,0.09,5,5,10,Film Web Break',
        'S6 Date Coder & Vision,0.07,3,0,6,Inkjet Printhead Clean',
        'S7 Shrink Wrap & Pallet,0.08,0,0,0,None'
      ].join('\n'),
      toc: {
        bottleneckCapMin: 2400, operatingExpense: 14000,
        products: [
          { name: '250ml Sparkle', price: 1.2, materialCost: 0.45, bnMin: 0.09, demandCap: 18000 },
          { name: '500ml Classic', price: 1.8, materialCost: 0.70, bnMin: 0.11, demandCap: 15000 },
          { name: '1L Family', price: 2.9, materialCost: 1.25, bnMin: 0.19, demandCap: 9000 }
        ]
      },
      vsm: {
        dailyDemand: 4800, availableSecPerDay: 27000, unitCost: 0.70, fifoStageIndex: 1, fifoHours: 2,
        stages: [
          { name: 'Preform Blow', vaCycleSec: 5, wipUnits: 9600 },
          { name: 'Rotary Fill', vaCycleSec: 7, wipUnits: 19200 },
          { name: 'Capping', vaCycleSec: 5, wipUnits: 4800 },
          { name: 'Labeling', vaCycleSec: 5, wipUnits: 4800 },
          { name: 'Palletize', vaCycleSec: 5, wipUnits: 4800 }
        ]
      },
      fmea: [
        { station: 'S3 Rotary Filler', mode: 'Under-Fill Net Content Violation', severity: 9, occurrence: 5, detection: 3, action: 'Inline checkweigher auto-eject & valve PM' },
        { station: 'S4 Torque Capper', mode: 'Loose Cap / Carbonation Loss', severity: 8, occurrence: 5, detection: 4, action: 'Magnetic clutch torque audit every 2h' },
        { station: 'S5 Sleeve Labeler', mode: 'Film Tear & Line Starve', severity: 6, occurrence: 6, detection: 2, action: 'Auto-splice dual-reel unwinder' }
      ],
      spc: { lsl: 495.0, usl: 505.0, valuesText: '500.2, 499.8, 500.5, 501.0, 499.6, 500.1, 499.9, 500.4, 500.8, 499.7' },
      forecast: { demandsText: '4300, 4450, 4520, 4680, 4710, 4820, 4900, 5050', alpha: 0.35, beta: 0.2, horizon: 3 },
      safetyStock: { avgDemand: 4800, stdDemand: 420, avgLeadTime: 3, stdLeadTime: 0.4, serviceLevelPct: 98 },
      damage: { marginPerUnit: 1.1, scrapCostPerUnit: 0.70, overheadPerHour: 380, shiftsPerYear: 600 },
      rca: {
        d2: '500ml PET bottles showing under-fill (<495 mL) on Filler Valve #12.',
        d3: 'Lock out Valve #12; verify net weight on 30-bottle sample.',
        d5: 'Root cause: swollen EPDM O-ring after hot CIP. Poka-Yoke: upgrade to Viton seal + PM kit.'
      }
    },

    steel: {
      id: 'steel',
      label: 'Heavy Steel & CNC Machining (6 Stn)',
      bnAvailableSec: 27000,
      shiftDemand: 180,
      oee: { shiftMin: 480, plannedStopMin: 30, breakdownMin: 55, changeoverMin: 35, idealCycleMin: 2.1, totalUnits: 145, defects: 9 },
      csv: [
        'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
        'S1 Band Saw Cut,1.80,8,5,1,Blade Tooth Chip',
        'S2 Rough Turning,2.20,12,10,2,Insert Wear & Chip Nest',
        'S3 5-Axis Milling,2.85,24,15,4,Spindle Chatter & Heavy Fixture Setup',
        'S4 Heat Treat Load,1.90,5,5,1,Thermocouple Drift',
        'S5 Precision Grind,2.30,6,0,1,Wheel Dress Delay',
        'S6 CMM Inspect & Pack,1.95,0,0,0,None'
      ].join('\n'),
      toc: {
        bottleneckCapMin: 2400, operatingExpense: 32000,
        products: [
          { name: 'Gearbox Case', price: 680, materialCost: 260, bnMin: 28, demandCap: 50 },
          { name: 'Drive Flange', price: 390, materialCost: 150, bnMin: 12, demandCap: 120 },
          { name: 'Bearing Block', price: 480, materialCost: 200, bnMin: 16, demandCap: 80 }
        ]
      },
      vsm: {
        dailyDemand: 180, availableSecPerDay: 27000, unitCost: 240, fifoStageIndex: 2, fifoHours: 4,
        stages: [
          { name: 'Saw Cut', vaCycleSec: 108, wipUnits: 360 },
          { name: 'Rough Turn', vaCycleSec: 132, wipUnits: 540 },
          { name: '5-Axis Mill', vaCycleSec: 171, wipUnits: 900 },
          { name: 'Heat Treat', vaCycleSec: 114, wipUnits: 360 },
          { name: 'Grind & CMM', vaCycleSec: 255, wipUnits: 180 }
        ]
      },
      fmea: [
        { station: 'S3 5-Axis Milling', mode: 'Bore Out-of-Round / Chatter', severity: 9, occurrence: 6, detection: 5, action: 'Balanced shrink-fit holder & acoustic chatter monitor' },
        { station: 'S5 Precision Grind', mode: 'Shaft OD Offset Drift (Cpk < 1.0)', severity: 8, occurrence: 6, detection: 4, action: 'In-process Marposs gauge auto-offset compensation' },
        { station: 'S4 Heat Treat', mode: 'Case Hardness Below 58 HRC', severity: 9, occurrence: 3, detection: 4, action: 'Quench oil agitation sensor & lot Rockwell test' }
      ],
      // Exact PDF Page 5 Skill 10 Shaft-Turning Process Capability scenario (USL=25.05, LSL=24.95, shifted mean ~25.02)
      spc: { lsl: 24.95, usl: 25.05, valuesText: '25.02, 25.03, 25.01, 25.02, 25.04, 25.01, 25.02, 25.03, 25.00, 25.02' },
      forecast: { demandsText: '155, 160, 168, 165, 175, 180, 178, 190', alpha: 0.3, beta: 0.2, horizon: 3 },
      safetyStock: { avgDemand: 180, stdDemand: 22, avgLeadTime: 8, stdLeadTime: 1.5, serviceLevelPct: 98 },
      damage: { marginPerUnit: 280, scrapCostPerUnit: 220, overheadPerHour: 650, shiftsPerYear: 500 },
      rca: {
        d2: 'Shaft OD drifting +0.02 mm off nominal (Cp=1.11, Cpk=0.67 -> high scrap) on S5 Grinder.',
        d3: 'Recenter CNC tool wear offset by -0.02 mm; 100% micrometer check.',
        d5: 'Root cause: thermal spindle growth after warm-up. Poka-Yoke: auto in-process gauge offset feedback.'
      }
    }
  };

  global.LineDiagDatasets = FACTORY_SCENARIOS;
})(typeof window !== 'undefined' ? window : globalThis);
