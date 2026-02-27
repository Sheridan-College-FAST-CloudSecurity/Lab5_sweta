#!/usr/bin/env python3

import requests
import time
import threading
import statistics
import csv
from datetime import datetime

# Configuration - REPLACE WITH YOUR URL
API_URL = "http://product-api-env.eba-abcdef.us-east-1.elasticbeanstalk.com/api/products"
NUM_REQUESTS = 100
CONCURRENT_WORKERS = 10

# Results storage
results = []
lock = threading.Lock()

def make_request(request_id):
    """Make a single request and record metrics"""
    start_time = time.time()
    
    try:
        response = requests.get(API_URL, timeout=5)
        duration = (time.time() - start_time) * 1000  # Convert to ms
        
        # Try to determine cache source
        try:
            data = response.json()
            source = data.get('source', 'unknown')
        except:
            source = 'unknown'
        
        with lock:
            results.append({
                'request_id': request_id,
                'duration': duration,
                'status': response.status_code,
                'source': source,
                'timestamp': datetime.now().isoformat()
            })
            
        if request_id < 5:  # Print first few for visibility
            print(f"Request {request_id}: {duration:.2f}ms, Source: {source}")
            
    except Exception as e:
        with lock:
            results.append({
                'request_id': request_id,
                'duration': 0,
                'status': 999,
                'source': 'error',
                'error': str(e),
                'timestamp': datetime.now().isoformat()
            })
        print(f"Request {request_id} failed: {e}")

def run_load_test():
    """Run concurrent load test"""
    print("=" * 50)
    print("🚀 ADVANCED LOAD TEST")
    print("=" * 50)
    print(f"URL: {API_URL}")
    print(f"Requests: {NUM_REQUESTS}")
    print(f"Concurrent: {CONCURRENT_WORKERS}")
    print("=" * 50)
    
    # Create threads
    threads = []
    for i in range(1, NUM_REQUESTS + 1):
        thread = threading.Thread(target=make_request, args=(i,))
        threads.append(thread)
        thread.start()
        
        # Limit concurrency
        if i % CONCURRENT_WORKERS == 0:
            for t in threads[-CONCURRENT_WORKERS:]:
                t.join()
    
    # Wait for remaining threads
    for thread in threads:
        thread.join()
    
    # Save results to CSV
    filename = f"load-test-{datetime.now().strftime('%Y%m%d-%H%M%S')}.csv"
    with open(filename, 'w', newline='') as csvfile:
        fieldnames = ['request_id', 'duration', 'status', 'source', 'timestamp']
        writer = csv.DictWriter(csvfile, fieldnames=fieldnames)
        writer.writeheader()
        for r in results:
            writer.writerow({k: r.get(k, '') for k in fieldnames})
    
    # Print summary
    print("\n" + "=" * 50)
    print("📊 RESULTS SUMMARY")
    print("=" * 50)
    
    durations = [r['duration'] for r in results if r['duration'] > 0]
    if durations:
        print(f"Total Successful: {len(durations)}")
        print(f"Average: {statistics.mean(durations):.2f}ms")
        print(f"Median: {statistics.median(durations):.2f}ms")
        print(f"Min: {min(durations):.2f}ms")
        print(f"Max: {max(durations):.2f}ms")
        
        # Percentiles
        durations.sort()
        p95 = durations[int(len(durations) * 0.95)]
        p99 = durations[int(len(durations) * 0.99)]
        print(f"95th percentile: {p95:.2f}ms")
        print(f"99th percentile: {p99:.2f}ms")
        
        # Cache stats
        cache_hits = len([r for r in results if r.get('source') == 'cache'])
        cache_misses = len([r for r in results if r.get('source') == 'database'])
        print(f"\nCache Hits: {cache_hits} ({cache_hits/len(results)*100:.1f}%)")
        print(f"Cache Misses: {cache_misses} ({cache_misses/len(results)*100:.1f}%)")
    
    print(f"\n📁 Results saved to: {filename}")

if __name__ == "__main__":
    run_load_test()