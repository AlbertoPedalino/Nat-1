// The action-economy categories a sheet action card files under (an adapter
// action's `cat`), with the label each shows. A card's category is what using
// it costs, not what it gives: Action Surge grants an action but costs none.
//   attack   — part of the Attack action or a rider on a hit (Sneak Attack,
//              Vow of Enmity); listed with the Actions.
//   action / bonus / reaction — costs that action.
//   special  — no action, or set off by something else (a rest, a failed
//              save, casting a spell); shown as "Other".
export const ACTION_CATEGORY_LABELS = Object.freeze({
  attack: 'Attack',
  action: 'Action',
  bonus: 'Bonus Action',
  reaction: 'Reaction',
  special: 'Other',
});

export const ACTION_CATEGORIES = Object.freeze(Object.keys(ACTION_CATEGORY_LABELS));
