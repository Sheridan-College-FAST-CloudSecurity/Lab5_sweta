#!/bin/bash

# Configuration - REPLACE WITH YOUR URL
API_URL="http://product-api-env.eba-abcdef.us-east-1.elasticbeanstalk.com/api/products"
REQUESTS=50
CONCURRENT=5

echo "=========================================="
echo "🚀 Starting Load Test"
echo "=========================================="
echo "URL: $API_URL"
echo "Total Requests: $REQUESTS"
echo "Concurrent: $CONCURRENT"
echo "=========================================="

# Create results file
RESULTS_FILE="load-test-results-$(date +%Y%m%d-%H%M%S).csv"
echo "timestamp,response_time_ms,status,source" > $RESULTS_FILE

# Function to make a single request
make_request() {
    local id=$1
    local start=$(date +%s%N)
    
    # Make request and capture response and headers
    response=$(curl -s -w "\n%{http_code}" $API_URL)
    local end=$(date +%s%N)
    local duration=$((($end - $start)/1000000)) # Convert to ms
    
    local body=$(echo "$response" | head -n -1)
    local status=$(echo "$response" | tail -n1)
    
    # Try to determine if from cache
    local source="unknown"
    if [[ $body == *"cache"* ]]; then
        source="cache"
    elif [[ $body == *"database"* ]]; then
        source="database"
    fi
    
    echo "$(date +%s),$duration,$status,$source" >> $RESULTS_FILE
    
    if [ $id -le 5 ]; then
        echo "Request $id: ${duration}ms, Source: $source"
    fi
}

# Run requests
for ((i=1; i<=REQUESTS; i++)); do
    make_request $i &
    
    # Limit concurrent requests
    if (( $i % $CONCURRENT == 0 )); then
        wait
        echo "Completed $i requests..."
    fi
done

wait

echo "=========================================="
echo "✅ Load Test Complete"
echo "Results saved to: $RESULTS_FILE"
echo "=========================================="

# Calculate stats
echo ""
echo "📊 SUMMARY STATISTICS:"
echo "=========================================="

# Calculate average and count cache hits
awk -F',' '
NR>1 {
    sum+=$2; count++
    if ($2 > max || max=="") max=$2
    if (min=="" || $2 < min) min=$2
    if ($4=="cache") cache_hits++
    if ($4=="database") cache_misses++
}
END {
    print "Total Requests: " count
    print "Average Response: " sum/count "ms"
    print "Min Response: " min "ms"
    print "Max Response: " max "ms"
    print "Cache Hits: " cache_hits " (" (cache_hits/count*100) "%)"
    print "Cache Misses: " cache_misses " (" (cache_misses/count*100) "%)"
}' $RESULTS_FILE