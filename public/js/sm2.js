/**
 * ===================================================================
 * FLASHIORA — SuperMemo (SM-2) Spaced Repetition Engine
 * Phase 3: Mathematical Memory Retention Scheduling
 * ===================================================================
 * 
 * Implements the scientific SuperMemo-2 (SM-2) spaced repetition
 * algorithm to model the human forgetting curve.
 * 
 * Variables per card:
 * - easinessFactor (EF): float >= 1.3, baseline 2.5
 * - repetitions (n): count of consecutive successful reviews (q >= 3)
 * - intervalDays (I): days until next scheduled review
 * - nextReviewDate: ISO date string (YYYY-MM-DD)
 * - lastReviewedDate: ISO date string (YYYY-MM-DD)
 * - history: array of { date, qualityScore, ef, intervalDays }
 */

(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SM2Engine = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_EF = 2.5;
  const MIN_EF = 1.3;

  /**
   * Helper: Format Date to YYYY-MM-DD
   */
  function formatDate(date) {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Get Today's date string YYYY-MM-DD
   */
  function getTodayString() {
    return formatDate(new Date());
  }

  /**
   * Core SuperMemo SM-2 Calculation
   * @param {Object} params
   * @param {number} params.easinessFactor Current EF (baseline 2.5)
   * @param {number} params.repetitions Current consecutive repetition count
   * @param {number} params.intervalDays Current interval in days
   * @param {number} params.qualityScore Performance rating 0-5
   * @param {Date|string} [params.currentDate] Base date for next review (default today)
   * @returns {Object} { easinessFactor, repetitions, intervalDays, nextReviewDate, isReset }
   */
  function computeIntervalForGrade(q, n, prevInterval, currentEF, updatedEF) {
    if (q < 3) {
      return { repetitions: 0, intervalDays: 0, isReset: true };
    }

    const baseInterval = Math.max(0, Number(prevInterval) || 0);
    const goodEF = Math.max(MIN_EF, Number(currentEF) || DEFAULT_EF);

    let goodInt;
    if (n === 0) {
      goodInt = 2;
    } else if (n === 1) {
      goodInt = Math.max(baseInterval + 2, 6);
    } else {
      goodInt = Math.max(baseInterval + 1, Math.round(baseInterval * goodEF));
    }

    let finalInt;
    if (q === 3) {
      // Hard: shorter than Good, scaled conservatively
      if (n === 0) {
        finalInt = 1;
      } else if (n === 1) {
        finalInt = Math.min(goodInt - 1, Math.max(baseInterval + 1, Math.round(goodInt * 0.65)));
      } else {
        const hardFactor = Math.max(1.2, Math.min(1.5, updatedEF * 0.6));
        finalInt = Math.min(goodInt - 1, Math.max(baseInterval + 1, Math.round(baseInterval * hardFactor)));
      }
    } else if (q >= 5) {
      // Easy: longer than Good via SM-2 Easy bonus
      if (n === 0) {
        finalInt = 4;
      } else if (n === 1) {
        finalInt = Math.max(goodInt + 2, Math.round(goodInt * 1.45));
      } else {
        finalInt = Math.max(goodInt + 1, Math.round(baseInterval * updatedEF * 1.3));
      }
    } else {
      // Good (q === 4)
      finalInt = goodInt;
    }

    return {
      repetitions: n + 1,
      intervalDays: Math.max(1, finalInt),
      isReset: false
    };
  }

  function calculate({
    easinessFactor = DEFAULT_EF,
    repetitions = 0,
    intervalDays = 0,
    qualityScore = 4,
    currentDate = new Date()
  }) {
    const q = Math.max(0, Math.min(5, Number(qualityScore)));
    const currentEf = Number(easinessFactor) || DEFAULT_EF;
    const n = Math.max(0, Number(repetitions) || 0);
    const prevInterval = Math.max(0, Number(intervalDays) || 0);

    // 1. Standard SM-2 Easiness Factor update
    // EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
    const efDelta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
    let ef = currentEf + efDelta;
    if (ef < MIN_EF) ef = MIN_EF;
    ef = parseFloat(ef.toFixed(2));

    // 2. Calculate new Repetitions & Distinct Interval per quality rating
    const step = computeIntervalForGrade(q, n, prevInterval, currentEf, ef);

    // 3. Compute Next Review Date (local YYYY-MM-DD)
    const base = new Date(currentDate);
    base.setDate(base.getDate() + step.intervalDays);
    const nextReviewDate = formatDate(base);

    return {
      easinessFactor: ef,
      repetitions: step.repetitions,
      intervalDays: step.intervalDays,
      nextReviewDate,
      isReset: step.isReset,
      qualityScore: q
    };
  }

  /**
   * Determine if a card is due for review today
   * @param {Object} card 
   * @param {string} [targetDateString] YYYY-MM-DD (defaults to today)
   */
  function isCardDue(card, targetDateString = getTodayString()) {
    if (!card) return false;
    // New card never reviewed
    if (!card.nextReviewDate) return true;
    // Scheduled on or before target date
    return card.nextReviewDate <= targetDateString;
  }

  /**
   * Filter a deck to only cards due today
   * @param {Array} cards 
   * @param {string} [targetDateString]
   */
  function filterDueCards(cards, targetDateString = getTodayString()) {
    if (!Array.isArray(cards)) return [];
    return cards.filter(c => isCardDue(c, targetDateString));
  }

  /**
   * Preview what the interval will be for each of the 4 rating buttons
   * (Again: 1, Hard: 3, Good: 4, Easy: 5)
   * @param {Object} card 
   */
  function getIntervalPreviews(card) {
    const ef = card?.easinessFactor || DEFAULT_EF;
    const n = card?.repetitions || 0;
    const i = card?.intervalDays || 0;

    const previewAgain = calculate({ easinessFactor: ef, repetitions: n, intervalDays: i, qualityScore: 1 });
    const previewHard  = calculate({ easinessFactor: ef, repetitions: n, intervalDays: i, qualityScore: 3 });
    const previewGood  = calculate({ easinessFactor: ef, repetitions: n, intervalDays: i, qualityScore: 4 });
    const previewEasy  = calculate({ easinessFactor: ef, repetitions: n, intervalDays: i, qualityScore: 5 });

    function formatIntervalText(days, score) {
      if (score < 3) return '< 10m (today)';
      if (days === 1) return '1 day';
      if (days < 30) return `${days} days`;
      const months = Math.round(days / 30);
      return `${months} mo`;
    }

    return {
      again: { days: previewAgain.intervalDays, text: formatIntervalText(previewAgain.intervalDays, 1) },
      hard:  { days: previewHard.intervalDays,  text: formatIntervalText(previewHard.intervalDays,  3) },
      good:  { days: previewGood.intervalDays,  text: formatIntervalText(previewGood.intervalDays,  4) },
      easy:  { days: previewEasy.intervalDays,  text: formatIntervalText(previewEasy.intervalDays,  5) }
    };
  }

  /**
   * Apply SM-2 review score to a card object in-place and return updated card
   */
  function applyReview(card, qualityScore) {
    const res = calculate({
      easinessFactor: card.easinessFactor || DEFAULT_EF,
      repetitions: card.repetitions || 0,
      intervalDays: card.intervalDays || 0,
      qualityScore
    });

    card.easinessFactor = res.easinessFactor;
    card.repetitions = res.repetitions;
    card.intervalDays = res.intervalDays;
    card.nextReviewDate = res.nextReviewDate;
    card.lastReviewedDate = getTodayString();

    if (!Array.isArray(card.history)) card.history = [];
    card.history.push({
      date: getTodayString(),
      score: qualityScore,
      ef: res.easinessFactor,
      interval: res.intervalDays
    });

    return card;
  }

  return {
    calculate,
    isCardDue,
    filterDueCards,
    getIntervalPreviews,
    applyReview,
    getTodayString,
    formatDate,
    DEFAULT_EF,
    MIN_EF
  };
}));
