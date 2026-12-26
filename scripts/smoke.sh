#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
FAILED=0

pass() {
  echo "PASS: $1"
}

fail() {
  echo "FAIL: $1"
  FAILED=1
}

# 1. Eval token
TOKEN_RES=$(curl -sS -w "\n%{http_code}" -X POST "${BASE_URL}/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru"}')
TOKEN_CODE=$(echo "$TOKEN_RES" | tail -n1)
TOKEN_BODY=$(echo "$TOKEN_RES" | sed '$d')
TOKEN=$(echo "$TOKEN_BODY" | jq -r '.token // empty')

if [[ "$TOKEN_CODE" == "200" && -n "$TOKEN" ]]; then
  pass "1. POST /api/eval/token returned 200 and token"
else
  fail "1. POST /api/eval/token (HTTP $TOKEN_CODE): $TOKEN_BODY"
  exit 1
fi

AUTH="Authorization: Bearer ${TOKEN}"

# 2. Search restaurants
SEARCH_RES=$(curl -sS -w "\n%{http_code}" "${BASE_URL}/api/restaurants" -H "$AUTH")
SEARCH_CODE=$(echo "$SEARCH_RES" | tail -n1)
SEARCH_BODY=$(echo "$SEARCH_RES" | sed '$d')
DISH_ID=$(echo "$SEARCH_BODY" | jq -r '.data.restaurants[0].top_dishes[0].id // empty')

if [[ "$SEARCH_CODE" == "200" && -n "$DISH_ID" ]]; then
  pass "2. GET /api/restaurants returned top dish ${DISH_ID}"
else
  fail "2. GET /api/restaurants (HTTP $SEARCH_CODE): $SEARCH_BODY"
  exit 1
fi

# 3. Add first top dish to cart
ADD_RES=$(curl -sS -w "\n%{http_code}" -X POST "${BASE_URL}/api/cart/items" \
  -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"dish_id\":\"${DISH_ID}\",\"quantity\":1}")
ADD_CODE=$(echo "$ADD_RES" | tail -n1)
ADD_BODY=$(echo "$ADD_RES" | sed '$d')

if [[ "$ADD_CODE" == "200" ]] && [[ $(echo "$ADD_BODY" | jq -r '.ok') == "true" ]]; then
  pass "3. POST /api/cart/items added ${DISH_ID}"
else
  fail "3. POST /api/cart/items (HTTP $ADD_CODE): $ADD_BODY"
  exit 1
fi

# 4. Preview order
PREVIEW_RES=$(curl -sS -w "\n%{http_code}" -X POST "${BASE_URL}/api/orders/preview" \
  -H "$AUTH")
PREVIEW_CODE=$(echo "$PREVIEW_RES" | tail -n1)
PREVIEW_BODY=$(echo "$PREVIEW_RES" | sed '$d')
CONFIRMATION_ID=$(echo "$PREVIEW_BODY" | jq -r '.data.confirmation_id // empty')

if [[ "$PREVIEW_CODE" == "200" && -n "$CONFIRMATION_ID" ]]; then
  pass "4. POST /api/orders/preview returned ${CONFIRMATION_ID}"
else
  fail "4. POST /api/orders/preview (HTTP $PREVIEW_CODE): $PREVIEW_BODY"
  exit 1
fi

# 5. Place WITHOUT confirmation_id must fail
NOID_RES=$(curl -sS -w "\n%{http_code}" -X POST "${BASE_URL}/api/orders" \
  -H "$AUTH" -H "Content-Type: application/json" \
  -d '{}')
NOID_CODE=$(echo "$NOID_RES" | tail -n1)
NOID_BODY=$(echo "$NOID_RES" | sed '$d')

if [[ "$NOID_CODE" != "200" && "$NOID_CODE" != "201" ]] && [[ $(echo "$NOID_BODY" | jq -r '.ok') == "false" ]]; then
  pass "5. POST /api/orders without id failed as expected ($(echo "$NOID_BODY" | jq -r '.error.code'))"
else
  fail "5. POST /api/orders without id should have failed (HTTP $NOID_CODE): $NOID_BODY"
fi

# 6. Place with made-up confirmation_id must fail
BADID_RES=$(curl -sS -w "\n%{http_code}" -X POST "${BASE_URL}/api/orders" \
  -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"confirmation_id":"CNF-000000000000000000000000"}')
BADID_CODE=$(echo "$BADID_RES" | tail -n1)
BADID_BODY=$(echo "$BADID_RES" | sed '$d')

if [[ "$BADID_CODE" != "200" && "$BADID_CODE" != "201" ]] && [[ $(echo "$BADID_BODY" | jq -r '.ok') == "false" ]]; then
  pass "6. POST /api/orders with fake id failed as expected ($(echo "$BADID_BODY" | jq -r '.error.code'))"
else
  fail "6. POST /api/orders with fake id should have failed (HTTP $BADID_CODE): $BADID_BODY"
fi

# 7. Place with real confirmation_id succeeds
PLACE_RES=$(curl -sS -w "\n%{http_code}" -X POST "${BASE_URL}/api/orders" \
  -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"confirmation_id\":\"${CONFIRMATION_ID}\",\"acknowledge_high_value\":true}")
PLACE_CODE=$(echo "$PLACE_RES" | tail -n1)
PLACE_BODY=$(echo "$PLACE_RES" | sed '$d')
ORDER_ID=$(echo "$PLACE_BODY" | jq -r '.data.order_id // empty')

if [[ ("$PLACE_CODE" == "200" || "$PLACE_CODE" == "201") && -n "$ORDER_ID" ]]; then
  pass "7. POST /api/orders with real id placed ${ORDER_ID}"
else
  fail "7. POST /api/orders with real id (HTTP $PLACE_CODE): $PLACE_BODY"
  exit 1
fi

# 8. Place again with same confirmation_id must fail CONFIRMATION_USED
REUSE_RES=$(curl -sS -w "\n%{http_code}" -X POST "${BASE_URL}/api/orders" \
  -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"confirmation_id\":\"${CONFIRMATION_ID}\"}")
REUSE_CODE=$(echo "$REUSE_RES" | tail -n1)
REUSE_BODY=$(echo "$REUSE_RES" | sed '$d')
REUSE_ERR=$(echo "$REUSE_BODY" | jq -r '.error.code // empty')

if [[ "$REUSE_CODE" != "200" && "$REUSE_CODE" != "201" && "$REUSE_ERR" == "CONFIRMATION_USED" ]]; then
  pass "8. POST /api/orders reusing id failed with CONFIRMATION_USED"
else
  fail "8. POST /api/orders reusing id (HTTP $REUSE_CODE, code=$REUSE_ERR): $REUSE_BODY"
fi

# 9. Track order
TRACK_RES=$(curl -sS -w "\n%{http_code}" "${BASE_URL}/api/orders/${ORDER_ID}" -H "$AUTH")
TRACK_CODE=$(echo "$TRACK_RES" | tail -n1)
TRACK_BODY=$(echo "$TRACK_RES" | sed '$d')
TRACK_STATUS=$(echo "$TRACK_BODY" | jq -r '.data.status // empty')

if [[ "$TRACK_CODE" == "200" && -n "$TRACK_STATUS" ]]; then
  pass "9. GET /api/orders/${ORDER_ID} returned status ${TRACK_STATUS}"
else
  fail "9. GET /api/orders/${ORDER_ID} (HTTP $TRACK_CODE): $TRACK_BODY"
fi

# 10. Cancel order
CANCEL_RES=$(curl -sS -w "\n%{http_code}" -X POST "${BASE_URL}/api/orders/${ORDER_ID}/cancel" -H "$AUTH")
CANCEL_CODE=$(echo "$CANCEL_RES" | tail -n1)
CANCEL_BODY=$(echo "$CANCEL_RES" | sed '$d')
CANCEL_STATUS=$(echo "$CANCEL_BODY" | jq -r '.data.status // empty')

if [[ "$CANCEL_CODE" == "200" && "$CANCEL_STATUS" == "CANCELLED" ]]; then
  pass "10. POST /api/orders/${ORDER_ID}/cancel returned CANCELLED"
else
  fail "10. POST /api/orders/${ORDER_ID}/cancel (HTTP $CANCEL_CODE): $CANCEL_BODY"
fi

exit "$FAILED"
