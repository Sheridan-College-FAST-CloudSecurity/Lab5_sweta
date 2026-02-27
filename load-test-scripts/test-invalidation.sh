#!/bin/bash

API_URL="http://product-api-env.eba-abcdef.us-east-1.elasticbeanstalk.com/api/products"

echo "=========================================="
echo "🔄 CACHE INVALIDATION TEST"
echo "=========================================="

# Step 1: Warm up the cache
echo -e "\n📌 Step 1: Warming up cache..."
curl -s $API_URL > /dev/null
echo "✓ Cache warmed"

# Step 2: Verify cache hit
echo -e "\n📌 Step 2: Checking cache hit..."
RESPONSE=$(curl -s $API_URL)
SOURCE=$(echo $RESPONSE | grep -o '"source":"[^"]*"' | cut -d'"' -f4)
echo "Source: $SOURCE"
if [ "$SOURCE" = "cache" ]; then
    echo "✓ Cache hit confirmed"
else
    echo "✗ Not a cache hit - check configuration"
fi

# Step 3: Measure response time (cached)
echo -e "\n📌 Step 3: Measuring cached response time..."
time (curl -s $API_URL > /dev/null)

# Step 4: Add new product (invalidates cache)
echo -e "\n📌 Step 4: Adding new product (invalidating cache)..."
curl -s -X POST $API_URL \
  -H "Content-Type: application/json" \
  -d '{"name":"Invalidation Test","price":9.99,"category":"Testing"}' > /dev/null
echo "✓ Product added, cache invalidated"

# Step 5: Get products again (should be cache miss)
echo -e "\n📌 Step 5: Fetching after invalidation (expect cache miss)..."
RESPONSE=$(curl -s $API_URL)
SOURCE=$(echo $RESPONSE | grep -o '"source":"[^"]*"' | cut -d'"' -f4)
echo "Source: $SOURCE"
if [ "$SOURCE" = "database" ]; then
    echo "✓ Cache miss confirmed - invalidation working"
else
    echo "✗ Still cache hit - invalidation may not be working"
fi

# Step 6: Measure response time (uncached)
echo -e "\n📌 Step 6: Measuring uncached response time..."
time (curl -s $API_URL > /dev/null)

# Step 7: Get products again (should be cache hit again)
echo -e "\n📌 Step 7: Fetching again (expect cache hit)..."
sleep 1
RESPONSE=$(curl -s $API_URL)
SOURCE=$(echo $RESPONSE | grep -o '"source":"[^"]*"' | cut -d'"' -f4)
echo "Source: $SOURCE"

echo -e "\n=========================================="
echo "✅ Invalidation test complete"
echo "=========================================="