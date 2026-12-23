export const restaurantOrderTransitions = Object.freeze({
  queued: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: [],
  cancelled: []
});

export function canTransitionRestaurantOrder(currentStatus, nextStatus) {
  return Boolean(restaurantOrderTransitions[currentStatus]?.includes(nextStatus));
}
