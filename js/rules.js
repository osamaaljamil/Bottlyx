(function (global) {
  'use strict';

  var SYMPTOMS = [
    {
      id: 'output',
      title: 'Output below target',
      subtitle: 'Line misses shift volume or customer takt',
      questions: [
        'Does one specific station consistently have WIP piled up right in front of it?',
        'Are total unplanned stops or changeovers taking more than 10% of shift time?',
        'Are you running multiple SKUs on a constrained machine with different margins?'
      ]
    },
    {
      id: 'wip',
      title: 'Long lead time or high WIP',
      subtitle: 'Excess inventory between stages and slow order turnaround',
      questions: [
        'Do you need to quantify how much cutting WIP will shorten lead time at current throughput?',
        'Are upstream stations pushing batches without a pull signal or bin cap?',
        'Are operator work elements unevenly loaded across stations?'
      ]
    },
    {
      id: 'stops',
      title: 'Frequent stops or breakdowns',
      subtitle: 'Unplanned downtime and micro-stops eroding run time',
      questions: [
        'Are equipment breakdowns or jams the largest chunk of lost shift minutes?',
        'Are short minor stops or reduced speeds hiding inside run time?',
        'Do you have downtime reasons logged per station?'
      ]
    },
    {
      id: 'scrap',
      title: 'Scrap or rework',
      subtitle: 'High defect rate or startup rejects reducing good output',
      questions: [
        'Is quality yield below 95% of total produced units?',
        'Are defects concentrated during startup/changeover vs. steady production?',
        'Is scrap happening at or downstream of the bottleneck station?'
      ]
    },
    {
      id: 'changeover',
      title: 'Long changeovers',
      subtitle: 'Slow setups forcing large batches and lost capacity',
      questions: [
        'Are setup steps currently done while the machine is stopped that could be prepped offline?',
        'Do you have multiple SKUs competing for constrained bottleneck minutes?',
        'Do changeovers happen multiple times per day or week?'
      ]
    }
  ];

  function resolveTriageRoute(symptomId, answers, ctx) {
    var ans = answers || {};
    var st = (ctx && ctx.state) || {};
    var oeeRes = (ctx && ctx.oeeRes) || {};
    var bnRes = (ctx && ctx.bnRes) || {};
    var shiftDemand = Number(st.shiftDemand || 320);
    var bnAvailableSec = Number(st.bnAvailableSec || 27000);
    var shiftHours = Math.max(1, bnAvailableSec / 3600);
    var estThroughput = Math.max(1, Math.round((bnRes.shiftCapacity || shiftDemand) / shiftHours));

    if (symptomId === 'output') {
      if (ans[0] === 'yes') {
        return {
          targetTab: 'bottleneck',
          methodName: 'Bottleneck Finder (Takt vs. Cycle Time)',
          reason: 'WIP accumulation directly upstream of one station signals a static capacity constraint.',
          prefillNote: 'Prefilled shift time (' + bnAvailableSec + ' s) & demand (' + shiftDemand + ' u).',
          prefills: { bnAvailableSec: bnAvailableSec, shiftDemand: shiftDemand }
        };
      }
      if (ans[2] === 'yes') {
        return {
          targetTab: 'toc',
          methodName: 'TOC Product Mix (Throughput / Bottleneck Min)',
          reason: 'When SKUs compete on a constrained resource, ranking by unit margin creates the Margin Trap.',
          prefillNote: 'Prefilled constraint capacity (' + ((st.toc && st.toc.bottleneckCapMin) || 2400) + ' min/wk).',
          prefills: { tocCapMin: (st.toc && st.toc.bottleneckCapMin) || 2400 }
        };
      }
      return {
        targetTab: 'oee',
        methodName: 'OEE Loss Tree & Six Big Losses',
        reason: 'Decompose lost output into Availability, Performance, and Quality losses.',
        prefillNote: 'Loaded current shift OEE parameters.',
        prefills: { plannedTime: oeeRes.plannedTime || 450 }
      };
    }

    if (symptomId === 'wip') {
      if (ans[1] === 'yes') {
        return {
          targetTab: 'kanban',
          methodName: 'Kanban Pull Sizing',
          reason: 'Uncontrolled push production builds WIP piles; cap loop inventory with Kanban cards.',
          prefillNote: 'Prefilled shift demand (' + shiftDemand + ' u) & shift length (' + shiftHours.toFixed(1) + ' h).',
          prefills: { kanban: { shiftDemand: shiftDemand, shiftHours: shiftHours } }
        };
      }
      if (ans[0] === 'yes') {
        return {
          targetTab: 'littles-law',
          methodName: "Little's Law WIP Analysis",
          reason: 'Quantify exact lead-time reduction from lowering WIP at constant throughput.',
          prefillNote: 'Prefilled throughput (' + estThroughput + ' u/h).',
          prefills: { littlesLaw: { throughput: estThroughput } }
        };
      }
      if (ans[2] === 'yes') {
        var takt = Math.max(1, Math.round(bnRes.taktSec || st.rpwTaktSec || 42));
        return {
          targetTab: 'balancing',
          methodName: 'RPW Line Balancing',
          reason: 'Uneven station workloads create starving, blocking, and buffer buildup.',
          prefillNote: 'Prefilled target Takt (' + takt + ' s).',
          prefills: { rpwTaktSec: takt }
        };
      }
      return {
        targetTab: 'vsm',
        methodName: 'Value Stream Math (PCE & FIFO Lane)',
        reason: 'Map inventory days of supply across stages and test FIFO lane cash/lead-time savings.',
        prefillNote: 'Opened Value Stream Math with stage WIP profile.',
        prefills: {}
      };
    }

    if (symptomId === 'stops') {
      return {
        targetTab: 'oee',
        methodName: 'OEE Loss Tree & Downtime Pareto',
        reason: 'Quantify Availability vs. Performance losses and rank breakdown reasons on the Pareto chart.',
        prefillNote: 'Loaded shift downtime and Pareto breakdown.',
        prefills: { plannedTime: oeeRes.plannedTime || 450 }
      };
    }

    if (symptomId === 'scrap') {
      return {
        targetTab: 'oee',
        methodName: 'OEE Quality Loss Breakdown',
        reason: 'Isolate startup vs. production reject time losses before launching floor SPC/8D.',
        prefillNote: 'Opened OEE Quality pillar & Six Big Losses split.',
        prefills: { plannedTime: oeeRes.plannedTime || 450 }
      };
    }

    if (symptomId === 'changeover') {
      if (ans[1] === 'yes' && ans[0] !== 'yes') {
        return {
          targetTab: 'toc',
          methodName: 'TOC Product Mix',
          reason: 'Protect constrained bottleneck capacity by prioritizing highest Throughput per Bottleneck Minute.',
          prefillNote: 'Prefilled constraint capacity (' + ((st.toc && st.toc.bottleneckCapMin) || 2400) + ' min/wk).',
          prefills: { tocCapMin: (st.toc && st.toc.bottleneckCapMin) || 2400 }
        };
      }
      return {
        targetTab: 'smed',
        methodName: 'SMED Changeover Reduction',
        reason: 'Convert internal setup elements to external offline prep and streamline clamps/adjustments.',
        prefillNote: 'Opened SMED task audit & EPQ lot-size reduction.',
        prefills: {}
      };
    }

    return null;
  }

  function generateDiagnosisFindings(ctx) {
    var oeeInput = (ctx && ctx.oeeInput) || {};
    var oeeRes = (ctx && ctx.oeeRes) || {};
    var bnRes = (ctx && ctx.bnRes) || {};
    var rpwRes = (ctx && ctx.rpwRes) || {};
    var tocRes = (ctx && ctx.tocRes) || {};
    var shiftDemand = Number((ctx && ctx.shiftDemand) || (bnRes && bnRes.demand) || 0);
    var idealCt = Math.max(0.01, Number(oeeInput.idealCycleMin || 1.2));

    var findings = [];

    // 1. Bottleneck Constraint Overload
    if (bnRes && bnRes.valid && bnRes.shortfall > 0 && bnRes.bottleneck) {
      findings.push({
        id: 'bottleneck-overload',
        severity: 'CRITICAL',
        score: 1000 + bnRes.shortfall * 10,
        title: 'Bottleneck Overload at ' + bnRes.bottleneck.name,
        evidence: bnRes.bottleneck.name + ' cycle time (' + bnRes.bottleneck.cycleSec + ' s) exceeds Takt (' + bnRes.taktSec.toFixed(1) + ' s) at ' + bnRes.bottleneck.utilPct.toFixed(1) + '% utilization; shift capacity is ' + bnRes.shiftCapacity + ' vs. ' + shiftDemand + ' demand.',
        whatsHappening: 'A single static constraint caps total line output regardless of how fast upstream or downstream stations run.',
        doNext: 'Exploit and elevate ' + bnRes.bottleneck.name + ' (offload work elements, cut setup/breakdowns at the constraint, or add parallel capacity).',
        doNot: 'Do not speed up non-bottleneck stations—that only inflates WIP ahead of ' + bnRes.bottleneck.name + '.',
        gain: '+' + bnRes.shortfall.toFixed(0) + ' units/shift recovered to close demand gap',
        estimatedGainUnits: bnRes.shortfall,
        targetTab: 'bottleneck'
      });
    }

    // 2. OEE Availability Loss (Breakdowns & Changeovers)
    if (oeeRes && oeeRes.plannedTime > 0 && oeeRes.A < 0.90) {
      var availLostMin = Number(oeeInput.breakdownMin || 0) + Number(oeeInput.changeoverMin || 0);
      var estAvailUnits = (availLostMin * 0.5 * (oeeRes.P || 1) * (oeeRes.Q || 1)) / idealCt;
      var availSev = oeeRes.A < 0.75 ? 'CRITICAL' : 'HIGH';
      findings.push({
        id: 'oee-availability',
        severity: availSev,
        score: (availSev === 'CRITICAL' ? 950 : 650) + estAvailUnits * 5,
        title: 'Availability Loss Eroding Run Time (' + (oeeRes.A * 100).toFixed(1) + '%)',
        evidence: availLostMin.toFixed(0) + ' min lost to breakdowns (' + Number(oeeInput.breakdownMin || 0) + 'm) and changeovers (' + Number(oeeInput.changeoverMin || 0) + 'm) out of ' + oeeRes.plannedTime.toFixed(0) + 'm planned.',
        whatsHappening: 'Unplanned stoppages and setup delays directly remove productive hours from the shift.',
        doNext: 'Attack top Pareto downtime cause with targeted PM and convert internal setup steps via SMED.',
        doNot: 'Do not mask downtime with overtime before eliminating repeat breakdown modes.',
        gain: '+' + estAvailUnits.toFixed(1) + ' units/shift by cutting downtime in half',
        estimatedGainUnits: estAvailUnits,
        targetTab: 'oee'
      });
    }

    // 3. OEE Quality / Scrap Loss
    if (oeeRes && oeeRes.Q < 0.95 && Number(oeeInput.defects || 0) > 0) {
      var defectUnits = Number(oeeInput.defects || 0);
      var qualSev = oeeRes.Q < 0.85 ? 'CRITICAL' : 'HIGH';
      findings.push({
        id: 'oee-quality',
        severity: qualSev,
        score: (qualSev === 'CRITICAL' ? 940 : 620) + defectUnits * 8,
        title: 'Scrap & Quality Yield Loss (' + (oeeRes.Q * 100).toFixed(1) + '%)',
        evidence: defectUnits + ' defective units out of ' + Number(oeeInput.totalUnits || 0) + ' total (' + ((1 - oeeRes.Q) * 100).toFixed(1) + '% scrap rate).',
        whatsHappening: 'Machine capacity and material are consumed producing non-conforming parts, especially costly if scrapped after the bottleneck.',
        doNext: 'Separate startup vs. steady-state rejects, place poka-yoke checks before the bottleneck, and run floor SPC/8D.',
        doNot: 'Do not increase line speed while scrap is elevated—speeding up amplifies defect volume.',
        gain: '+' + defectUnits.toFixed(0) + ' units/shift recoverable by eliminating scrap',
        estimatedGainUnits: defectUnits,
        targetTab: 'oee'
      });
    }

    // 4. OEE Performance / Speed Loss
    if (oeeRes && oeeRes.P < 0.85 && oeeRes.speedLossMin > 0) {
      var estSpeedUnits = (oeeRes.speedLossMin * 0.5 * (oeeRes.Q || 1)) / idealCt;
      findings.push({
        id: 'oee-performance',
        severity: 'MODERATE',
        score: 480 + estSpeedUnits * 4,
        title: 'Speed & Minor-Stop Loss (' + (oeeRes.P * 100).toFixed(1) + '%)',
        evidence: oeeRes.speedLossMin.toFixed(1) + ' min lost to micro-stops and sub-ideal cycle times during ' + oeeRes.runTime.toFixed(0) + 'm of run time.',
        whatsHappening: 'Short jams, sensor trips, and conservative feed rates reduce effective throughput without showing up as major breakdowns.',
        doNext: 'Log micro-stops for one shift and restore nominal cycle parameters on the constraint.',
        doNot: 'Do not blame operators before checking feeder alignment, tooling wear, and PLC dwell timers.',
        gain: '+' + estSpeedUnits.toFixed(1) + ' units/shift at 50% speed-loss recovery',
        estimatedGainUnits: estSpeedUnits,
        targetTab: 'oee'
      });
    }

    // 5. RPW Line Balance Delay
    if (rpwRes && rpwRes.valid && rpwRes.balanceDelay > 0.15) {
      var savedUnits = Math.max(1, Math.round(rpwRes.balanceDelay * 20));
      findings.push({
        id: 'rpw-imbalance',
        severity: rpwRes.balanceDelay > 0.25 ? 'HIGH' : 'MODERATE',
        score: 420 + rpwRes.balanceDelay * 200,
        title: 'Line Imbalance (' + (rpwRes.balanceDelay * 100).toFixed(1) + '% Balance Delay)',
        evidence: 'RPW assigns ' + rpwRes.nActual + ' stations (theoretical min ' + rpwRes.nMin + ') at ' + (rpwRes.efficiency * 100).toFixed(1) + '% efficiency (SI = ' + rpwRes.smoothnessIndex.toFixed(2) + ').',
        whatsHappening: 'Idle time is unevenly stranded on lightly loaded stations while peak stations dictate pace.',
        doNext: 'Split long work elements or rebalance tasks across ' + rpwRes.nMin + '–' + rpwRes.nActual + ' stations.',
        doNot: 'Do not add headcount before rebalancing precedence-feasible tasks.',
        gain: '+' + savedUnits + ' units/shift equivalent capacity via balanced labor',
        estimatedGainUnits: savedUnits,
        targetTab: 'balancing'
      });
    }

    // 6. TOC Margin Trap
    if (tocRes && tocRes.plansDiffer && tocRes.trapDiff > 0) {
      var eqUnits = Math.max(1, Math.round(tocRes.trapDiff / 50));
      findings.push({
        id: 'toc-margin-trap',
        severity: 'HIGH',
        score: 520 + Math.min(200, tocRes.trapDiff / 20),
        title: 'TOC Margin Trap ($' + tocRes.trapDiff.toLocaleString() + '/wk at Risk)',
        evidence: 'Ranking by unit margin yields $' + tocRes.marginTrap.totalT.toLocaleString() + ' throughput vs. $' + tocRes.optimal.totalT.toLocaleString() + ' using Throughput per Bottleneck Minute.',
        whatsHappening: 'High unit-margin SKUs consume disproportionate bottleneck minutes, starving higher cash-velocity products.',
        doNext: 'Schedule production in descending order of Throughput per Bottleneck Minute.',
        doNot: 'Do not incentivize sales or scheduling solely on unit gross margin when capacity is constrained.',
        gain: '+$' + tocRes.trapDiff.toLocaleString() + '/wk (~' + eqUnits + ' units/shift profit equivalent)',
        estimatedGainUnits: eqUnits,
        targetTab: 'toc'
      });
    }

    findings.sort(function (a, b) { return b.score - a.score; });
    return findings;
  }

  global.LineDiagRules = {
    SYMPTOMS: SYMPTOMS,
    resolveTriageRoute: resolveTriageRoute,
    generateDiagnosisFindings: generateDiagnosisFindings
  };
})(typeof window !== 'undefined' ? window : globalThis);
