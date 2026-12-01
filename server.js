const express = require('express');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const app = express();
const PORT = process.env.PORT || 10000;

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

const functionsDir = path.join(__dirname, 'netlify', 'functions');

// Match both /.netlify/functions/* and /api/* (including subpaths)
app.all(['/.netlify/functions/*splat', '/api/*splat'], async (req, res) => {
  const splat = Array.isArray(req.params.splat)
    ? req.params.splat
    : [req.params.splat];

  // First segment is the function filename (e.g., 'login' -> login.js)
  const functionName = splat[0];
  const functionPath = path.join(functionsDir, `${functionName}.js`);

  if (!functionName || !fs.existsSync(functionPath)) {
    console.warn(`Function not found: ${req.originalUrl} -> looked for ${functionPath}`);
    return res.status(404).json({ error: `Function '${functionName}' not found` });
  }

  try {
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
    console.error(`Error executing function ${functionName}:`, error);
    res.status(500).json({ error: 'Internal Server Error', details: error.message });
  }
});

// Serve built Vite frontend
const distPath = path.join(__dirname, 'frontend', 'dist');
app.use(express.static(distPath));

// Fallback to index.html for client-side routing
app.use((req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0:${PORT}`);
});
