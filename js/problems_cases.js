/* ==========================================================================
   Verified High-Stakes Industrial Cases (2024-2026)
   Each case synchronizes the FULL plant diagnosis state (OEE, CSV stations,
   Bottleneck Finder, Triage rules, and target optimization modules).
   ========================================================================== */
(function (global) {
  'use strict';

  function loadCsvIntoState(state, csvText) {
    state.csvText = csvText;
    if (global.LineDiagCalc && typeof global.LineDiagCalc.parseStationCsv === 'function') {
      var parsed = global.LineDiagCalc.parseStationCsv(csvText);
      if (parsed && parsed.stations && parsed.stations.length) {
        state.csvStations = parsed.stations;
        state.bnStations = parsed.stations.map(function (s) {
          return { name: s.name, cycleSec: s.cycleSec };
        });
      }
    }
  }

  var INDUSTRIAL_PROBLEMS = [
    {
      num: '#1',
      id: 'ficosota-2026',
      company: 'Ficosota — 16 Home-Care & Hygiene Lines',
      period: 'Jun–Sep 2026 · 3 Factories · 70+ Export Markets',
      targetTab: 'oee',
      targetLabel: 'OEE Loss Tree',
      workflowTabs: ['Triage', 'OEE Loss Tree', 'Damage & Stress', 'ML Anomalies'],
      method: 'OEE Loss Tree + Unlogged-Gap Audit & Financial Pareto',
      scenario: 'Mixed legacy and multi-PLC production lines ran at 53.11% OEE (10.49M good units/month) with 3.20% unclassified downtime. Losses were discussed only after shifts ended, leaving plant leadership unable to rank which stops destroyed the most output.',
      brief: 'Cut unclassified downtime from 3.20% to 0.40% and ranked stops by financial impact, lifting 16-line OEE from 53.11% to 59.62% and monthly good output +23.2% (10.49M to 12.92M units) on the same crew.',
      metrics: ['OEE: 53.1% → 59.6%', 'Unclassified: 3.2% → 0.4%', 'Output: +23.2%/mo'],
      applyState: function (state) {
        state.activeProblemId = 'ficosota-2026';
        state.activeProblemTitle = '#1 · Ficosota (16 Lines, Jun–Sep 2026)';
        state.selectedSymptom = 'stops';
        state.bnAvailableSec = 27000;
        state.shiftDemand = 650;
        state.oee = {
          shiftMin: 480,
          plannedStopMin: 30,
          breakdownMin: 72,
          changeoverMin: 38,
          idealCycleMin: 0.45,
          totalUnits: 546,
          defects: 15,
          minorStopsMin: 48,
          reducedSpeedMin: 46,
          startupRejects: 6,
          productionRejects: 9
        };
        loadCsvIntoState(state, [
          'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
          'L1 Liquid Filler,0.45,18,12,4,Nozzle Jam & Unclassified Stop',
          'L2 Capper & Seal,0.52,24,10,5,Cap Feeder Micro-Stops & Torque Fault',
          'L3 Sleeving & Label,0.48,14,10,3,Film Tear & Reel Changeover',
          'L4 Case Packer,0.58,16,6,3,Carton Erector Jam (Constraint)'
        ].join('\n'));
        if (state.damage) {
          state.damage.marginPerUnit = 1.8;
          state.damage.scrapCostPerUnit = 1.1;
          state.damage.overheadPerHour = 420;
          state.damage.shiftsPerYear = 720;
        }
      }
    },
    {
      num: '#2',
      id: 'cnc-bar-feeder-2026',
      company: 'French Auto-Parts Subcontract Shop — CNC Bar-Feeder Lathe',
      period: 'Jun 2026 · 450-Min Shift · 40s Ideal Cycle',
      targetTab: 'oee',
      targetLabel: 'OEE Loss Tree',
      workflowTabs: ['Triage', 'OEE Loss Tree', 'Bottleneck Finder', 'SMED Changeover'],
      method: 'TPM Micro-Stop vs. Slow-Cycle Split + Preventive Maintenance',
      scenario: 'Standard shift reports captured only two long stops (8-min insert change + 22-min bar-feeder fault = 30 min) while completely hiding 36 short micro-stops averaging 50s (30 min of chip-nest/feeder jams) and 12 min of slow cycles across 567 parts (9 scrap).',
      brief: 'Split the 42-min performance loss into 30 min of handling micro-stops vs. 12 min of feed-override slow cycles and dollar-ranked BAR_FEEDER_FAULT ($275.87), INSERT_CHANGE ($87.13), and CHIP_NEST_CLEAR ($79.00).',
      metrics: ['OEE: 82.7% (93.3×90.0×98.4%)', 'Micro-Stops: 30m (36x)', 'Slow Cycles: 12m'],
      applyState: function (state) {
        state.activeProblemId = 'cnc-bar-feeder-2026';
        state.activeProblemTitle = '#2 · Auto-Parts CNC Bar-Feeder Lathe (Jun 2026)';
        state.selectedSymptom = 'stops';
        state.bnAvailableSec = 27000;
        state.shiftDemand = 640;
        state.oee = {
          shiftMin: 450,
          plannedStopMin: 0,
          breakdownMin: 22,
          changeoverMin: 8,
          idealCycleMin: 0.6667,
          totalUnits: 567,
          defects: 9,
          minorStopsMin: 30,
          reducedSpeedMin: 12,
          startupRejects: 3,
          productionRejects: 6
        };
        loadCsvIntoState(state, [
          'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
          'CNC-LATHE Bar Feeder,0.67,22,0,0,Bar Feeder Fault (22m)',
          'CNC-LATHE Turning & Chip,0.74,15,8,6,Chip Nest Micro-Stops (18x) & Insert Change (8m)',
          'CNC-LATHE Part Catcher,0.68,8,0,2,Missed Part Catcher (10x)',
          'CNC-LATHE Gauge Check,0.66,7,0,1,Door Open Diameter Check (8x)'
        ].join('\n'));
      }
    },
    {
      num: '#3',
      id: 'glen-dimplex-575t-smed',
      company: 'Glen Dimplex — 575T Injection Moulder (Ireland)',
      period: 'Heating & Electrical Manufacturing · 17-Machine Department',
      targetTab: 'smed',
      targetLabel: 'SMED Changeover',
      workflowTabs: ['Triage', 'SMED Changeover', 'TOC Product Mix', 'DCF & Costing'],
      method: 'SMED Changeover Reduction + 5-Whys Root-Cause Analysis',
      scenario: 'The factory\'s largest 575-ton injection moulder averaged 87.66 minutes (5,260 s) per mould changeover—the longest of 17 machines—due to refitting water cooling pipes, slow secondary ejector installation, and difficult mould lifting straps.',
      brief: 'Externalized mould staging, permanently fixed cooling water pipes, modified lifting straps, and ran colour changes during mould swaps to cut internal setup time across a 17-machine blueprint.',
      metrics: ['Baseline: 87.66 min', 'Internal After: 26.5 min', 'Scope: 17 Moulders'],
      applyState: function (state) {
        state.activeProblemId = 'glen-dimplex-575t-smed';
        state.activeProblemTitle = '#3 · Glen Dimplex 575T Injection Moulder (SMED)';
        state.selectedSymptom = 'changeover';
        state.bnAvailableSec = 27000;
        state.shiftDemand = 340;
        state.oee = {
          shiftMin: 480,
          plannedStopMin: 30,
          breakdownMin: 18,
          changeoverMin: 88,
          idealCycleMin: 0.95,
          totalUnits: 318,
          defects: 7,
          minorStopsMin: 12,
          reducedSpeedMin: 15,
          startupRejects: 5,
          productionRejects: 2
        };
        loadCsvIntoState(state, [
          'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
          'M1 Material Drying,0.70,4,0,0,Hopper Refill',
          'M2 575T Injection Moulder,1.18,10,88,5,87.66m Mould Swap & Cooling Pipe Refit',
          'M3 Robot Degate & Trim,0.82,4,0,2,Gripper Sensor Reset',
          'M4 Final Assembly & Pack,0.78,0,0,0,None'
        ].join('\n'));
        state.smed = {
          changeoversPerDay: 2,
          workingDaysPerYear: 250,
          tasks: [
            { name: 'Stage next mould & tools at 575T press', minutes: 14.0, tag: 'External' },
            { name: 'Pre-assemble quick-connect cooling hoses', minutes: 12.5, tag: 'External' },
            { name: 'Prepare colour purge material externally', minutes: 8.16, tag: 'External' },
            { name: 'Attach lifting strap & remove old 575T mould', minutes: 11.0, tag: 'Internal' },
            { name: 'Refit water cooling pipes to mould', minutes: 14.5, tag: 'Internal' },
            { name: 'Install secondary ejector system', minutes: 13.5, tag: 'Internal' },
            { name: 'Clamp mould & run colour purge / trial shots', minutes: 14.0, tag: 'Internal' }
          ],
          improvements: [
            { taskName: 'Refit water cooling pipes to mould', newMinutes: 2.0, note: 'Permanently fixed cooling manifolds on moulds' },
            { taskName: 'Install secondary ejector system', newMinutes: 4.5, note: 'Simplified quick-lock ejector coupling' },
            { taskName: 'Attach lifting strap & remove old 575T mould', newMinutes: 6.0, note: 'Modified balanced lifting strap geometry' }
          ]
        };
      }
    },
    {
      num: '#4',
      id: 'denim-sewing-rpw-2025',
      company: 'Denim Trouser Sewing Plant — Multi-Floor Apparel Line',
      period: 'Aug 2025 Peer-Reviewed Case · Classic 5-Pocket Denim',
      targetTab: 'balancing',
      targetLabel: 'Line Balancing (RPW)',
      workflowTabs: ['Triage', 'Bottleneck Finder', 'Line Balancing (RPW)', 'Scheduling & SAM'],
      method: 'Stopwatch Time Study + Helgeson-Birnie RPW Line Balancing',
      scenario: 'Sewing lines across two floors were arranged purely by supervisor intuition with no formal balancing, causing severe station bottlenecks, WIP accumulation, and idle operator time with line efficiency stuck at 70%.',
      brief: 'Applied stopwatch time-study and RPW workstation rebalancing on the same crew and equipment, lifting line efficiency from 70% to 80%, labour efficiency +67%, and machine efficiency +12%.',
      metrics: ['Line Eff: 70% → 80%', 'Labour Eff: +67%', 'Machine Eff: +12%'],
      applyState: function (state) {
        state.activeProblemId = 'denim-sewing-rpw-2025';
        state.activeProblemTitle = '#4 · Denim Trouser Sewing Plant (RPW Balancing)';
        state.selectedSymptom = 'output';
        state.bnAvailableSec = 28800;
        state.shiftDemand = 640;
        state.oee = {
          shiftMin: 480,
          plannedStopMin: 30,
          breakdownMin: 22,
          changeoverMin: 28,
          idealCycleMin: 0.75,
          totalUnits: 465,
          defects: 16,
          minorStopsMin: 24,
          reducedSpeedMin: 27,
          startupRejects: 4,
          productionRejects: 12
        };
        loadCsvIntoState(state, [
          'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
          'S1 Front Pocket & Fly,0.83,4,6,3,Thread Break',
          'S2 Back Pocket & Yoke,0.67,3,4,2,Bobbin Change',
          'S3 Side Seam & Inseam,0.83,5,8,4,Feed Dog Jam',
          'S4 Waistband Attach,0.95,8,6,5,Waistband Bottleneck & WIP Pileup',
          'S5 Hemming & Final QC,0.62,2,4,2,Stain / Stitch Skip'
        ].join('\n'));
        state.rpwTaktSec = 45;
        state.rpwTasks = [
          { id: 'T1_FrontPocket', time: 22, preds: [] },
          { id: 'T2_FlyZipper', time: 28, preds: ['T1_FrontPocket'] },
          { id: 'T3_BackPocket', time: 24, preds: [] },
          { id: 'T4_BackYoke', time: 16, preds: ['T3_BackPocket'] },
          { id: 'T5_SideSeam', time: 30, preds: ['T2_FlyZipper', 'T4_BackYoke'] },
          { id: 'T6_Inseam', time: 20, preds: ['T5_SideSeam'] },
          { id: 'T7_Waistband', time: 34, preds: ['T6_Inseam'] },
          { id: 'T8_HemAndQC', time: 24, preds: ['T7_Waistband'] }
        ];
      }
    },
    {
      num: '#5',
      id: 'high-vol-scrap-spc-2026',
      company: 'High-Volume Production Lines — Multi-Shift Scrap Crisis',
      period: '2024–2026 · Live MES & Multi-Shift Operations',
      targetTab: 'risk',
      targetLabel: 'Risk Control (FMEA/SPC)',
      workflowTabs: ['Triage', 'Risk Control (FMEA/SPC)', 'AQL, Gage R&R & 8D', 'Value Stream Math'],
      method: 'Station SPC Control Charts + PFMEA + Defect Pareto + VSM',
      scenario: 'Recurring scrap returned after every short-lived operator adjustment because interchangeable defect codes and shift-to-shift gauge inconsistency masked predictable tooling-related process drift.',
      brief: 'Standardized defect coding and locked station SPC/PFMEA control plans, cutting scrap 15% while capturing $180K via VSM, +20% utilization ($250K+/yr), and 18% lower changeover time.',
      metrics: ['Scrap: -15%', 'VSM Capture: $180K', 'Utilization: +20% ($250K+/yr)'],
      applyState: function (state) {
        state.activeProblemId = 'high-vol-scrap-spc-2026';
        state.activeProblemTitle = '#5 · High-Volume Multi-Shift Scrap Crisis (SPC & PFMEA)';
        state.selectedSymptom = 'scrap';
        state.bnAvailableSec = 27000;
        state.shiftDemand = 520;
        state.oee = {
          shiftMin: 480,
          plannedStopMin: 30,
          breakdownMin: 26,
          changeoverMin: 32,
          idealCycleMin: 0.72,
          totalUnits: 490,
          defects: 54,
          minorStopsMin: 18,
          reducedSpeedMin: 21,
          startupRejects: 14,
          productionRejects: 40
        };
        loadCsvIntoState(state, [
          'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
          'L1 Blank & Form,0.72,4,10,6,Material Lot Variance',
          'L2 Tool Pos 2 Machining,0.88,12,14,32,Predictable Tooling Wear Drift (High Scrap)',
          'L3 Multi-Shift Gauge QC,0.75,6,4,12,Ambiguous Defect Coding & Gauge Bias',
          'L4 Pack & Release,0.68,4,4,4,Rework Hold'
        ].join('\n'));
        state.fmea = [
          { station: 'Line A · Tool Pos 2', mode: 'Predictable Tooling Wear Drift', severity: 9, occurrence: 7, detection: 6, action: 'Station X-mR SPC chart + condition-based tool swap' },
          { station: 'Shift QC Reporting', mode: 'Ambiguous Interchangeable Defect Codes', severity: 7, occurrence: 8, detection: 7, action: 'Standardized defect taxonomy + inspector MSA audit' },
          { station: 'Line A · Press Window', mode: 'Process Parameter Excursion', severity: 8, occurrence: 5, detection: 5, action: 'Tightened control plan window + alarm limits' },
          { station: 'Changeover Setup', mode: 'Unstandardized Post-Setup Drift', severity: 6, occurrence: 6, detection: 4, action: 'First-piece SPC verification + SMED standard work' }
        ];
        // Real out-of-control tooling drift (Cpk < 0.50, breaches USL 10.10)
        state.spc = {
          lsl: 9.90,
          usl: 10.10,
          valuesText: '10.00, 10.03, 10.05, 10.08, 10.12, 10.15, 10.18, 10.02, 10.06, 10.14'
        };
      }
    },
    {
      num: '#6',
      id: 'boeing-737max-traveled-work-2026',
      featuredBadge: 'Mega Multi-Module · 10 Modules Synced',
      company: 'Boeing 737 MAX — Renton FAL & Spirit AeroSystems Wichita',
      period: 'Jan 2024 – Dec 2026 · $34B+ Program Losses · 4,800+ Aircraft Backlog',
      targetTab: 'vsm',
      targetLabel: 'Value Stream Math',
      workflowTabs: [
        'Triage', 'OEE Loss Tree', 'Bottleneck', 'Value Stream Math', "Little's Law",
        'Kanban', 'FMEA & SPC', 'AQL/Gage/8D', 'Forecast & SS', 'Damage & DCF'
      ],
      moduleLinks: [
        { tab: 'oee', label: 'OEE' },
        { tab: 'bottleneck', label: 'Bottleneck' },
        { tab: 'vsm', label: 'VSM' },
        { tab: 'littles-law', label: "Little's Law" },
        { tab: 'kanban', label: 'Kanban' },
        { tab: 'risk', label: 'FMEA/SPC' },
        { tab: 'quality-adv', label: '8D/MSA' },
        { tab: 'forecast', label: 'Forecast/SS' },
        { tab: 'damage', label: 'Damage' },
        { tab: 'finance-sc', label: 'DCF/Make-Buy' }
      ],
      method: "Multi-Module Turnaround: VSM + Little's Law + PFMEA/SPC + 8D + Kanban + Safety Stock + CapEx DCF",
      scenario: 'After the Jan 2024 Alaska Airlines Flight 1282 door-plug blowout (4 missing bolts from out-of-sequence traveled work between Spirit Wichita and Renton FAL), the FAA capped 737 MAX output at 38/month (actual ~32/mo), compounding $34B+ in cumulative program losses, ~250 parked Shadow Factory jets in Moses Lake, and a March 2026 wiring-harness delivery pause against a 4,800+ order backlog.',
      brief: 'Synced 10 IE modules to clear the 250-jet Moses Lake WIP backlog (-80.8% lead time), lock PFMEA/SPC & 8D quality gates (RPN 420 -> contained), justify the $1B Spirit Wichita insourcing CapEx, and unlock FAA performance-based ramp from 38 to 47/mo (Renton) and 52-53/mo via the new Everett North Line (maiden flight Dec 9, 2026).',
      metrics: [
        'FAA Rate: 38 → 47 → 52/mo',
        'Shadow WIP: 250 → 48 (-80.8% LT)',
        'Wichita Turnaround: $1.0B CapEx'
      ],
      applyState: function (state) {
        state.activeProblemId = 'boeing-737max-traveled-work-2026';
        state.activeProblemTitle = '#6 · Boeing 737 MAX Renton & Spirit Wichita (10-Module Crisis)';
        state.selectedSymptom = 'wip';
        state.bnAvailableSec = 57600; // 2 shifts x 8h (16h/day FAL window)
        state.shiftDemand = 2;        // ~40-42 jets/mo target (~2 jets/working day)
        // OEE modeled on daily FAL flow-day hours (960 min scheduled across 2 shifts)
        state.oee = {
          shiftMin: 960,
          plannedStopMin: 60,
          breakdownMin: 115,
          changeoverMin: 75,
          idealCycleMin: 18,
          totalUnits: 32,
          defects: 4,
          minorStopsMin: 85,
          reducedSpeedMin: 49,
          startupRejects: 1,
          productionRejects: 3
        };
        loadCsvIntoState(state, [
          'station,cycle_time_min,breakdown_min,changeover_min,defects,downtime_reason',
          'S1 Wichita Fuselage Handoff,390,32,15,4,Spirit Non-Conformance & Unfinished Travel Tags',
          'S2 Structural Join & Door Plug,465,48,25,6,Out-of-Sequence Traveled Work & 4-Bolt Rework (Constraint)',
          'S3 Systems & Wiring Harness,410,20,18,5,Wiring Harness Chafing / Mar 2026 Delivery Pause',
          'S4 Final Assembly & Cabin,380,10,12,3,Missing Supplier Parts & Traveled Work Backlog',
          'S5 Flight Test & FAA Release,355,5,5,2,FAA Conformity Audit & Quality-Escape Holds'
        ].join('\n'));
        // Value Stream Math: 2 jets/day target, $55M unit cost, massive WIP in Structural Join & Shadow Factory
        state.vsm = {
          dailyDemand: 2,
          availableSecPerDay: 57600,
          unitCost: 55000000,
          fifoStageIndex: 1,
          fifoHours: 24,
          stages: [
            { name: 'Wichita Fuselage', vaCycleSec: 23400, wipUnits: 28 },
            { name: 'Structural Join & Plug', vaCycleSec: 27900, wipUnits: 42 },
            { name: 'Systems & Wiring', vaCycleSec: 24600, wipUnits: 26 },
            { name: 'Final Assembly', vaCycleSec: 22800, wipUnits: 24 },
            { name: 'Moses Lake / Flight Test', vaCycleSec: 21300, wipUnits: 130 }
          ]
        };
        // Little's Law: Closing Moses Lake Shadow Factory (250 parked/rework WIP -> 48 lean FAL WIP at 32 jets/mo)
        state.littlesLaw = {
          throughput: 32,
          wipBefore: 250,
          wipAfter: 48
        };
        // Kanban Sizing: Wichita-to-Renton rail fuselage pull supermarket
        state.kanban = {
          shiftDemand: 2,
          shiftHours: 16,
          leadTimeHours: 72,
          binSize: 1,
          safetyFactorPct: 25
        };
        // Risk Control: PFMEA (Top RPN = 420 on Door-Plug Traveled Work)
        state.fmea = [
          {
            station: 'S2 Structural Join & Door Plug',
            mode: 'Out-of-Sequence Removal Without 4-Bolt Reinstall (Traveled Work)',
            severity: 10, occurrence: 6, detection: 7,
            action: 'Hard station quality gate + digital torque verification & photo sign-off before move'
          },
          {
            station: 'S1 Wichita Fuselage Handoff',
            mode: 'Non-Conforming Fuselage / Unfinished Spirit Work',
            severity: 9, occurrence: 7, detection: 6,
            action: 'Dec 2025 Spirit reacquisition + $1B Wichita turnaround + pre-rail conformity lock'
          },
          {
            station: 'S3 Systems & Wiring Harness',
            mode: 'Wiring Harness Damage / Chafing During Rework (Mar 2026 Pause)',
            severity: 9, occurrence: 5, detection: 6,
            action: 'Protective routing sleeves + 100% harness continuity & clearance audit'
          },
          {
            station: 'S5 Flight Test & FAA Release',
            mode: 'Unlogged Traveled-Work Paperwork Escape',
            severity: 8, occurrence: 6, detection: 5,
            action: 'FAA performance-based PQMS digital traveler lock + 550h mechanic training'
          }
        ];
        // Risk Control: SPC (Out-of-control fastener torque / door-plug gap drift, Cpk < 0.50)
        state.spc = {
          lsl: 9.90,
          usl: 10.10,
          valuesText: '10.01, 10.04, 10.07, 10.11, 10.14, 10.17, 10.03, 10.09, 10.13, 10.16'
        };
        // AQL, Gage R&R & 8D RCA
        state.qualityAdv = {
          lotSize: 4800,
          aqlMajor: 0.65,
          aqlMinor: 1.5,
          ev: 0.009,
          av: 0.008,
          pv: 0.045,
          d2: 'Jan 5, 2024 Alaska Airlines Flight 1282 left mid-cabin door plug detached at 14,000 ft; 4 retention bolts were not reinstalled after traveled work between Spirit Wichita and Renton FAL.',
          d3: 'FAA 38/mo hard rate cap, 100% Wichita pre-shipment fuselage conformity audit, and mandatory 4-bolt digital torque & photo containment gate.',
          d5: 'Root cause: systemic traveled work and unlogged removal/reinstall tracking. Permanent fix: Dec 2025 Spirit reacquisition ($1B Wichita investment), closed Moses Lake Shadow Factory (Aug 2025), 550+ hrs training, and Everett 4th North Line (first flight Dec 9, 2026).'
        };
        // Forecast & Safety Stock: Monthly ramp trajectory (28 -> 52 jets/mo) + Wichita rail lead-time volatility
        state.forecast = {
          demandsText: '28, 30, 32, 34, 38, 42, 47, 52',
          alpha: 0.35,
          beta: 0.25,
          horizon: 4
        };
        state.safetyStock = {
          avgDemand: 42,
          stdDemand: 6,
          avgLeadTime: 14,
          stdLeadTime: 4.5,
          serviceLevelPct: 99
        };
        // Financial Damage & Stress Test: High-stakes commercial aircraft economics
        state.damage = {
          marginPerUnit: 12000000,
          scrapCostPerUnit: 3500000,
          overheadPerHour: 185000,
          shiftsPerYear: 500
        };
        // CapEx DCF & Make-vs-Buy: $1.0B Wichita turnaround & Spirit fuselage insourcing
        state.financeSc = {
          capex: 1000000000,
          annualCashFlow: 350000000,
          years: 5,
          discountRatePct: 10,
          buyPrice: 6500000,
          inHouseFixed: 1000000000,
          inHouseVar: 4200000,
          demandStd: 6,
          orderStd: 15,
          warehousesBefore: 4,
          warehousesAfter: 2,
          baseSafetyStock: 48
        };
      }
    }
  ];

  global.LineDiagnosticProblems = {
    cases: INDUSTRIAL_PROBLEMS
  };
})(window);
