import pdf from 'pdf-parse/lib/pdf-parse.js';

/**
 * Service to extract readable text and metadata from PDF buffers
 */
export async function parsePdfBuffer(dataBuffer) {
  try {
    const data = await pdf(dataBuffer);
    return {
      success: true,
      numPages: data.numpages,
      numRender: data.numrender,
      info: data.info,
      text: data.text.trim(),
      charCount: data.text.length
    };
  } catch (error) {
    console.error('PDF parsing error:', error);
    throw new Error(`Failed to extract text from PDF: ${error.message}`);
  }
}

export default {
  parsePdfBuffer
};
