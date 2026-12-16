// Symbol keys under a typed-answer box, for answers most keyboards can't type (P → Q, x ≤ 5, A ∪ B, Δ).
// A row of tappable keys appears only when the expected answer uses such symbols (or the question asks
// for logic in symbols), and inside that box ASCII stand-ins turn into the symbol as you type:
// -> becomes →, <-> ↔, => ⇒, <=> ⇔, >= ≥, <= ≤, != ≠. Marking reads both the same either way
// (js/marking.js), so the keys are a convenience, never a requirement.
const Symbols = (() => {
  const GROUPS = {
    logic: ['¬', '∧', '∨', '→', '↔', '∀', '∃', '∴'],
    sets: ['∈', '∉', '⊂', '⊆', '∪', '∩', '∅'],
    math: ['≠', '≤', '≥', '≈', '±', '×', '÷', '√', 'π', '∞', '²', '³', '°'],
    greek: ['α', 'β', 'γ', 'δ', 'Δ', 'θ', 'λ', 'μ', 'σ', 'Σ', 'Ω'],
    arrows: ['→', '⇌', '↑', '↓'],
  };
  // What in an answer calls for each group.
  const NEEDS = {
    logic: /[¬∧∨↔⇒⇔⟹⟷⊕∀∃∴⊃≡]|<->|<=>|=>|^\s*[¬~!]?\s*\p{L}\s*(?:→|->)\s*[¬~!]?\s*\p{L}\s*$/u,
    sets: /[∈∉⊂⊆⊃⊇∪∩∅]/,
    math: /[≠≤≥≈±×÷√π∞²³°]/,
    greek: /[α-ωΑ-Ω]/,
    arrows: /[→⇌↑↓]|->/,
  };
  // The question asks for logic written in symbols ("Write 'if P, then Q' using symbols").
  const ASKS_LOGIC = /\b(symbol|symbols|symbolic|notation)\b/i;
  const LOGIC_WORDS = /\b(if|then|implies|implication|conditional|biconditional|negation|conjunction|disjunction|statement|proposition|converse|contrapositive|inverse|and|or|not)\b/i;

  // The keys to show for a written question ({q, answer, accepted}); [] for an ordinary question.
  function keysFor(item) {
    const text = [item.answer, ...(item.accepted || [])].filter(Boolean).join('\n');
    const lines = text.split('\n');
    const want = new Set(Object.keys(NEEDS).filter(g => lines.some(l => NEEDS[g].test(l))));
    if (!want.size && ASKS_LOGIC.test(item.q || '') && LOGIC_WORDS.test(item.q || '')) want.add('logic');
    if (want.has('logic')) want.delete('arrows');            // its → is already in the logic row
    return [...new Set(Object.keys(GROUPS).filter(g => want.has(g)).flatMap(g => GROUPS[g]))];
  }

  // ASCII stand-ins → symbols. Longest first; "≤>" and "<→" catch <=> and <-> half way through typing.
  const SWAPS = [
    [/<->|<→/g, '↔'], [/<=>|≤>|<⇒/g, '⇔'], [/->/g, '→'], [/=>/g, '⇒'], [/>=/g, '≥'], [/<=/g, '≤'], [/!=/g, '≠'],
  ];
  const swap = s => SWAPS.reduce((t, [re, to]) => t.replace(re, to), s);
  // The box's new text and caret after the student typed: text on each side of the caret is swapped on
  // its own, so the caret stays where it was.
  function typed(value, caret = value.length) {
    const before = swap(value.slice(0, caret)), after = swap(value.slice(caret));
    return { value: before + after, caret: before.length };
  }

  return { GROUPS, keysFor, typed };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Symbols;
