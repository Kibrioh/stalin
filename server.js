const express = require('express');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const app = express();
const PORT = process.env.PORT || 10000;

// Parse JSON and URL-encoded bodies (keep raw body if needed)
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 1. Route Netlify Functions
const functionsDir = path.join(__dirname, 'netlify', 'functions');

app.all('/.netlify/functions/:functionName', async (req, res) => {
  const { functionName } = req.params;
  const functionPath = path.join(functionsDir, `${functionName}.js`);

  if (!fs.existsSync(functionPath)) {
    return res.status(404).json({ error: `Function '${functionName}' not found` });
  }

  try {
    // Support both CommonJS (require) and ES Modules (import)
    let fnModule;
    try {
      fnModule = require(functionPath);
    } catch (err) {
      if (err.code === 'ERR_REQUIRE_ESM') {
        fnModule = await import(pathToFileURL(functionPath).href);
      } else {
        throw err;
      }
    }

    const handler = fnModule.handler || fnModule.default;

    if (typeof handler !== 'function') {
      return res.status(500).json({ error: `No valid handler exported in ${functionName}.js` });
    }

    // Construct Netlify-compatible event object
    const event = {
      path: req.path,
      httpMethod: req.method,
      headers: req.headers,
      queryStringParameters: req.query,
      body:
        req.body && Object.keys(req.body).length > 0
          ? JSON.stringify(req.body)
          : undefined,
      isBase64Encoded: false,
    };

    const result = await handler(event, {});

    if (result && result.headers) {
      res.set(result.headers);
    }

    res.status((result && result.statusCode) || 200).send(result ? result.body : '');
  } catch (error) {
    console.error(`Error running function ${functionName}:`, error);
    res.status(500).json({ error: 'Internal Server Error', details: error.message });
  }
});

// 2. Serve built Vite static files
const distPath = path.join(__dirname, 'frontend', 'dist');
app.use(express.static(distPath));

// 3. Fallback to index.html for client-side routing (React Router, etc.)
app.get('*', (req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

// Bind to 0.0.0.0 as required by Render Web Services
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0:${PORT}`);
});
