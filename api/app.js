// api/app.js
const express = require('express');
const mysql = require('mysql2');
const redis = require('redis');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 8080;

// Middleware
app.use(cors());
app.use(express.json());

// ============================================
// DATABASE CONNECTION SETUP
// ============================================
const dbConfig = {
    host: process.env.RDS_HOSTNAME || 'localhost',
    user: process.env.RDS_USERNAME || 'admin',
    password: process.env.RDS_PASSWORD || 'password',
    database: process.env.RDS_DB_NAME || 'productdb',
    port: process.env.RDS_PORT || 3306,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

const pool = mysql.createPool(dbConfig).promise();

// Test database connection
async function testDBConnection() {
    try {
        const connection = await pool.getConnection();
        console.log(' Database connected successfully');
        connection.release();
        return true;
    } catch (error) {
        console.error(' Database connection failed:', error.message);
        return false;
    }
}

// ============================================
// REDIS CACHE SETUP
// ============================================
let redisClient;
let redisEnabled = false;

async function setupRedis() {
    try {
        const redisHost = process.env.REDIS_HOST;
        
        if (!redisHost) {
            console.log(' Redis host not configured, running without cache');
            return false;
        }

        redisClient = redis.createClient({
            url: `redis://${redisHost}:${process.env.REDIS_PORT || 6379}`
        });

        redisClient.on('error', (err) => {
            console.log('Redis Client Error:', err.message);
            redisEnabled = false;
        });

        redisClient.on('connect', () => {
            console.log(' Redis connected successfully');
            redisEnabled = true;
        });

        await redisClient.connect();
        return true;
    } catch (error) {
        console.log(' Redis initialization failed, continuing without cache:', error.message);
        return false;
    }
}

// ============================================
// DATABASE INITIALIZATION
// Create products table and insert sample data
// ============================================
async function initializeDatabase() {
    try {
        // Create products table
        await pool.query(`
            CREATE TABLE IF NOT EXISTS products (
                id INT AUTO_INCREMENT PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                description TEXT,
                price DECIMAL(10, 2),
                category VARCHAR(100),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log(' Products table ready');

        // Check if table is empty
        const [rows] = await pool.query('SELECT COUNT(*) as count FROM products');
        
        if (rows[0].count === 0) {
            // Insert sample products
            const sampleProducts = [
                ['Laptop', 'High-performance laptop with 16GB RAM', 999.99, 'Electronics'],
                ['Wireless Mouse', 'Ergonomic wireless mouse', 29.99, 'Electronics'],
                ['Desk Chair', 'Comfortable office chair', 249.99, 'Furniture'],
                ['4K Monitor', '27-inch 4K UHD monitor', 399.99, 'Electronics'],
                ['Mechanical Keyboard', 'RGB mechanical keyboard', 89.99, 'Electronics'],
                ['Notebook', 'Spiral notebook, pack of 5', 12.99, 'Stationery'],
                ['Desk Lamp', 'LED desk lamp with adjustable arm', 45.99, 'Furniture'],
                ['USB-C Cable', '6ft USB-C charging cable', 15.99, 'Electronics'],
                ['Headphones', 'Noise-cancelling Bluetooth headphones', 199.99, 'Electronics'],
                ['External SSD', '1TB portable SSD', 129.99, 'Electronics']
            ];
            
            for (const product of sampleProducts) {
                await pool.query(
                    'INSERT INTO products (name, description, price, category) VALUES (?, ?, ?, ?)',
                    product
                );
            }
            console.log(' Sample products inserted');
        }
    } catch (error) {
        console.error('Database initialization error:', error);
    }
}

// ============================================
// API ENDPOINTS
// ============================================

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'OK',
        timestamp: new Date().toISOString(),
        redis: redisEnabled ? 'connected' : 'disabled',
        database: 'connected'
    });
});

//  ENDPOINT 1: GET ALL PRODUCTS (WITH CACHING)
app.get('/api/products', async (req, res) => {
    const startTime = Date.now();
    const cacheKey = 'products:all';
    
    try {
        // Try to get from Redis cache first
        if (redisEnabled) {
            const cachedData = await redisClient.get(cacheKey);
            
            if (cachedData) {
                const responseTime = Date.now() - startTime;
                console.log(` CACHE HIT - Response time: ${responseTime}ms`);
                
                return res.json({
                    success: true,
                    data: JSON.parse(cachedData),
                    source: 'cache',
                    responseTime: responseTime,
                    count: JSON.parse(cachedData).length
                });
            }
            console.log(' CACHE MISS');
        }
        
        // Cache miss - get from database
        console.time('db-query');
        const [rows] = await pool.query('SELECT * FROM products ORDER BY id');
        console.timeEnd('db-query');
        
        const responseTime = Date.now() - startTime;
        
        // Store in Redis cache (expires in 60 seconds)
        if (redisEnabled && rows.length > 0) {
            await redisClient.setEx(cacheKey, 60, JSON.stringify(rows));
            console.log(' Data cached in Redis');
        }
        
        res.json({
            success: true,
            data: rows,
            source: 'database',
            responseTime: responseTime,
            count: rows.length
        });
        
    } catch (error) {
        console.error('Error fetching products:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

//  ENDPOINT 2: ADD NEW PRODUCT (WITH CACHE INVALIDATION)
app.post('/api/products', async (req, res) => {
    const { name, description, price, category } = req.body;
    
    // Validation
    if (!name || !price) {
        return res.status(400).json({ 
            success: false, 
            error: 'Name and price are required' 
        });
    }
    
    try {
        // Insert into database
        const [result] = await pool.query(
            'INSERT INTO products (name, description, price, category) VALUES (?, ?, ?, ?)',
            [name, description || '', price, category || 'Uncategorized']
        );
        
        // INVALIDATE CACHE - Delete the cached product list
        if (redisEnabled) {
            await redisClient.del('products:all');
            console.log(' Cache invalidated after product addition');
        }
        
        res.status(201).json({
            success: true,
            message: 'Product added successfully',
            data: {
                id: result.insertId,
                name,
                description,
                price,
                category
            }
        });
        
    } catch (error) {
        console.error('Error adding product:', error);
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

//  ENDPOINT 3: CLEAR CACHE (for testing)
app.post('/api/clear-cache', async (req, res) => {
    if (!redisEnabled) {
        return res.status(400).json({ 
            success: false, 
            message: 'Redis not enabled' 
        });
    }
    
    try {
        await redisClient.del('products:all');
        res.json({ 
            success: true, 
            message: 'Cache cleared successfully' 
        });
    } catch (error) {
        res.status(500).json({ 
            success: false, 
            error: error.message 
        });
    }
});

//  ENDPOINT 4: CACHE STATS
app.get('/api/cache-stats', async (req, res) => {
    if (!redisEnabled) {
        return res.json({ 
            enabled: false, 
            message: 'Redis not configured' 
        });
    }
    
    try {
        const info = await redisClient.info('stats');
        // Parse some basic stats
        const hitRate = info.split('\n')
            .find(line => line.includes('keyspace_hits'))
            ?.split(':')[1] || '0';
        const missRate = info.split('\n')
            .find(line => line.includes('keyspace_misses'))
            ?.split(':')[1] || '0';
        
        res.json({
            enabled: true,
            hits: hitRate,
            misses: missRate,
            hitRatio: (parseInt(hitRate) / (parseInt(hitRate) + parseInt(missRate) || 1)).toFixed(2)
        });
    } catch (error) {
        res.json({ 
            enabled: true, 
            error: error.message 
        });
    }
});

// ============================================
// START THE SERVER
// ============================================
async function startServer() {
    // Test database connection
    const dbConnected = await testDBConnection();
    if (!dbConnected) {
        console.warn(' Continuing without database connection - check your RDS settings');
    }
    
    // Setup Redis
    await setupRedis();
    
    // Initialize database tables
    await initializeDatabase();
    
    // Start listening
    app.listen(PORT, () => {
        console.log(` Server running on port ${PORT}`);
        console.log(` Environment: ${process.env.NODE_ENV || 'development'}`);
        console.log(` Cache enabled: ${redisEnabled ? 'Yes' : 'No'}`);
    });
}

startServer();

// Handle graceful shutdown
process.on('SIGTERM', async () => {
    console.log('SIGTERM received, closing connections...');
    if (redisEnabled) await redisClient.quit();
    await pool.end();
    process.exit(0);
});