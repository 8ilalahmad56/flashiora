import express from 'express';
import multer from 'multer';
import { parsePdfBuffer } from '../services/pdfService.js';
import { generateMCQs } from '../services/geminiService.js';

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 } // 25MB Max
});

/**
 * POST /api/upload
 * Handles PDF or text uploads and extracts readable contents
 */
router.post('/', upload.single('file'), async (req, res) => {
  try {
    let extractedText = '';
    let metadata = {};

    if (req.file) {
      if (req.file.mimetype === 'application/pdf') {
        const parsed = await parsePdfBuffer(req.file.buffer);
        extractedText = parsed.text;
        metadata = {
          pages: parsed.numPages,
          charCount: parsed.charCount,
          fileName: req.file.originalname
        };
      } else {
        extractedText = req.file.buffer.toString('utf-8');
        metadata = {
          charCount: extractedText.length,
          fileName: req.file.originalname
        };
      }
    } else if (req.body.text) {
      extractedText = req.body.text;
      metadata = {
        charCount: extractedText.length,
        fileName: 'Raw Study Notes'
      };
    } else {
      return res.status(400).json({ success: false, error: 'No file or text content provided' });
    }

    res.json({
      success: true,
      data: {
        text: extractedText,
        metadata
      }
    });
  } catch (err) {
    console.error('Upload Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
