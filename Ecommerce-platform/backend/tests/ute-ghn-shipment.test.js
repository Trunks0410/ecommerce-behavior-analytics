import test from "node:test";
import assert from "node:assert/strict";
import {
  UTE_STATES,
  UTE_STATE_DEFINITIONS,
  GHN_TO_UTE_STATUS_MAP,
  normalizeUteState,
  mapGhnStatusToUteState,
  getUteStateMeta,
  mapUteStateToShopOrderStatus,
  evaluateStateTransition,
} from "../src/modules/shipment/uteStateMachine.js";

test("UTE State Machine defines all 16 required states with Vietnamese labels and descriptions", () => {
  const requiredStates = [
    "WAITING_FOR_PACKING",
    "AWAITING_PICKUP",
    "PICKING_UP",
    "PICKUP_FAILED",
    "PICKED_UP",
    "IN_TRANSIT",
    "DELIVERING",
    "DELIVERY_FAILED",
    "REDELIVERY_REQUESTED",
    "RETURNING",
    "RETURNED",
    "DELIVERED",
    "CANCELLED",
    "LOST",
    "DAMAGED",
    "EXCEPTION",
  ];
  for (const state of requiredStates) {
    const def = UTE_STATE_DEFINITIONS[state];
    assert.ok(def, `Missing definition for ${state}`);
    assert.ok(def.label.length > 0, `Missing label for ${state}`);
    assert.ok(def.description.length > 0, `Missing description for ${state}`);
    assert.ok(Array.isArray(def.allowedNext), `Missing allowedNext for ${state}`);
  }
});

test("Maps real GHN Sandbox statuses to UTE Express states accurately", () => {
  assert.equal(mapGhnStatusToUteState("ready_to_pick"), UTE_STATES.AWAITING_PICKUP);
  assert.equal(mapGhnStatusToUteState("picking"), UTE_STATES.PICKING_UP);
  assert.equal(mapGhnStatusToUteState("picked"), UTE_STATES.PICKED_UP);
  assert.equal(mapGhnStatusToUteState("storing"), UTE_STATES.IN_TRANSIT);
  assert.equal(mapGhnStatusToUteState("transporting"), UTE_STATES.IN_TRANSIT);
  assert.equal(mapGhnStatusToUteState("delivering"), UTE_STATES.DELIVERING);
  assert.equal(mapGhnStatusToUteState("delivered"), UTE_STATES.DELIVERED);
  assert.equal(mapGhnStatusToUteState("delivery_fail"), UTE_STATES.DELIVERY_FAILED);
  assert.equal(mapGhnStatusToUteState("waiting_to_return"), UTE_STATES.RETURNING);
  assert.equal(mapGhnStatusToUteState("returned"), UTE_STATES.RETURNED);
  assert.equal(mapGhnStatusToUteState("cancel"), UTE_STATES.CANCELLED);
  assert.equal(mapGhnStatusToUteState("lost"), UTE_STATES.LOST);
  assert.equal(mapGhnStatusToUteState("damage"), UTE_STATES.DAMAGED);
  assert.equal(mapGhnStatusToUteState("unknown_code"), UTE_STATES.EXCEPTION);
  assert.ok(Object.keys(GHN_TO_UTE_STATUS_MAP).length >= 18);
});

test("Normalizes legacy shipment statuses without breaking historical records", () => {
  assert.equal(normalizeUteState("PENDING_PICKUP"), UTE_STATES.AWAITING_PICKUP);
  assert.equal(normalizeUteState("OUT_FOR_DELIVERY"), UTE_STATES.DELIVERING);
  assert.equal(normalizeUteState("FAILED"), UTE_STATES.DELIVERY_FAILED);
  assert.equal(normalizeUteState("RETURN_PENDING"), UTE_STATES.RETURNING);
  assert.equal(normalizeUteState("DELIVERED"), UTE_STATES.DELIVERED);
});

test("Prevents stale events and terminal state overrides", () => {
  const staleCheck = evaluateStateTransition({
    currentState: UTE_STATES.DELIVERING,
    nextState: UTE_STATES.IN_TRANSIT,
    eventTime: "2026-12-01T10:00:00Z",
    lastEventAt: "2026-12-01T12:00:00Z",
  });
  assert.equal(staleCheck.allowed, false);
  assert.equal(staleCheck.reason, "STALE_EVENT");

  const terminalCheck = evaluateStateTransition({
    currentState: UTE_STATES.DELIVERED,
    nextState: UTE_STATES.CANCELLED,
    eventTime: "2026-12-01T13:00:00Z",
    lastEventAt: "2026-12-01T12:00:00Z",
  });
  assert.equal(terminalCheck.allowed, false);
  assert.equal(terminalCheck.reason, "TERMINAL_STATE_LOCKED");

  const invalidCheck = evaluateStateTransition({
    currentState: UTE_STATES.WAITING_FOR_PACKING,
    nextState: UTE_STATES.DELIVERED,
  });
  assert.equal(invalidCheck.allowed, false);
  assert.equal(invalidCheck.reason, "INVALID_TRANSITION");

  const validRetryCheck = evaluateStateTransition({
    currentState: UTE_STATES.DELIVERY_FAILED,
    nextState: UTE_STATES.REDELIVERY_REQUESTED,
    eventTime: "2026-12-01T14:00:00Z",
    lastEventAt: "2026-12-01T12:00:00Z",
  });
  assert.equal(validRetryCheck.allowed, true);
  assert.equal(validRetryCheck.reason, "VALID_TRANSITION");
});

test("Maps UTE states cleanly to ShopOrder statuses", () => {
  assert.equal(mapUteStateToShopOrderStatus(UTE_STATES.WAITING_FOR_PACKING), "PREPARING");
  assert.equal(mapUteStateToShopOrderStatus(UTE_STATES.AWAITING_PICKUP), "SHIPPING");
  assert.equal(mapUteStateToShopOrderStatus(UTE_STATES.DELIVERED), "DELIVERED");
  assert.equal(mapUteStateToShopOrderStatus(UTE_STATES.DELIVERY_FAILED), "FAILED");
  assert.equal(mapUteStateToShopOrderStatus(UTE_STATES.RETURNING), "RETURN_PENDING");
  assert.equal(mapUteStateToShopOrderStatus(UTE_STATES.RETURNED), "RETURNED");
  assert.equal(mapUteStateToShopOrderStatus(UTE_STATES.CANCELLED), "CANCELLED");
  assert.equal(getUteStateMeta(UTE_STATES.DELIVERY_FAILED).label, "Giao hàng thất bại");
});
