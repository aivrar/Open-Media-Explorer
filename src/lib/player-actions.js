// Computer queues, library updates and Quick EQ are app-wide. They call the
// player that owns the bound controls, without importing the facade or its
// dependencies. Merely importing another player must not change that owner.
export let playerActions = null;

export function bindPlayerActions(actions) {
  playerActions = Object.freeze(actions);
}
