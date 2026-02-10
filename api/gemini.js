/**
 * Vercel Serverless Function - Gemini API 代理
 */

const ALLOWED_ORIGINS = [
    'https://ai-personal-artdirector-af49b69c-1403805956.tcloudbaseapp.com',
    'https://scene-analyzer-v42-225036-6-1403805956.sh.run.tcloudbase.com',
    '*'
];

function getCORSHeaders(origin) {
    return {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '86400'
    };
}

function formatGeminiError(result, status, model) {
    const errorMsg = result.error?.message || JSON.stringify(result);
    if (status === 401 || status === 403) return `API Key 无效: ${errorMsg}`;
    if (status === 404) return `模型 ${model} 不存在: ${errorMsg}`;
    if (status === 429) return `请求过于频繁: ${errorMsg}`;
    return `Gemini API 错误 (HTTP ${status}): ${errorMsg}`;
}

export default async function handler(req, res) {
    const corsHeaders = getCORSHeaders(req.headers.origin);
    Object.entries(corsHeaders).forEach(([key, value]) => res.setHeader(key, value));
    
    if (req.method === 'OPTIONS') { res.status(204).end(); return; }
    if (req.method !== 'POST') { res.status(405).json({ success: false, error: 'Use POST' }); return; }
    
    try {
        const { action, model, api_key, prompt, image, image_type, generation_config } = req.body;
        const apiKey = api_key || process.env.GEMINI_API_KEY;
        if (!apiKey) { res.status(400).json({ success: false, error: 'API Key required' }); return; }
        
        const modelName = model || 'gemini-2.5-flash';
        let result;
        
        if (action === 'analyze') {
            result = await handleAnalyze(apiKey, modelName, prompt, image, image_type, generation_config);
        } else if (action === 'generate') {
            result = await handleGenerate(apiKey, modelName, prompt, generation_config);
        } else {
            res.status(400).json({ success: false, error: `Unknown action: ${action}` }); return;
        }
        
        res.status(200).json(result);
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
}

async function handleAnalyze(apiKey, model, prompt, imageBase64, imageType, config) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const requestBody = {
        contents: [{ parts: [] }],
        generationConfig: config || { temperature: 0.7, maxOutputTokens: 8192 }
    };
    
    if (imageBase64) {
        const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
        requestBody.contents[0].parts.push({ inline_data: { mime_type: imageType || 'image/jpeg', data: base64Data } });
    }
    if (prompt) requestBody.contents[0].parts.push({ text: prompt });
    
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(requestBody) });
    const result = await response.json();
    
    if (!response.ok) throw new Error(formatGeminiError(result, response.status, model));
    
    if (result.candidates?.[0]?.content?.parts) {
        const textPart = result.candidates[0].content.parts.find(p => p.text);
        if (textPart) return { success: true, result: textPart.text, model, usage: result.usageMetadata };
    }
    throw new Error('Gemini 返回格式异常');
}

async function handleGenerate(apiKey, model, prompt, config) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const requestBody = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: config || { temperature: 0.7, maxOutputTokens: 4096 }
    };
    
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(requestBody) });
    const result = await response.json();
    
    if (!response.ok) throw new Error(formatGeminiError(result, response.status, model));
    if (result.candidates?.[0]?.content?.parts?.[0]?.text) {
        return { success: true, result: result.candidates[0].content.parts[0].text, model, usage: result.usageMetadata };
    }
    throw new Error('Gemini 返回格式异常');
}
