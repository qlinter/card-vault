// Shared by Next's request limit, client validation and persistent uploads.
const maxImagesPerCard = 5;
const maxRecognitionImageBytes = 10 * 1024 * 1024;
const maxRecognitionImages = 2;
const maxRecognitionRequestBytes = maxRecognitionImageBytes * maxRecognitionImages + 1024 * 1024;
const maxStoredImageBytes = 15 * 1024 * 1024;
const maxCardImageRequestBytes = maxImagesPerCard * maxStoredImageBytes + 1024 * 1024;

const maxCardEntryBatchImages = 20;
const maxCardEntryBatchBytes = 100 * 1024 * 1024;
const maxBatchRequestBytes = maxCardEntryBatchBytes + 5 * 1024 * 1024;

function imageSelectionError(files, count, bytes, countMessage, sizeMessage) {
  if (files.length > count) return countMessage;
  if (files.some(file => file.size > maxStoredImageBytes)) return "单张卡牌图片不能超过 15MB。";
  if (files.reduce((sum, file) => sum + file.size, 0) > bytes) return sizeMessage;
  return "";
}

function batchImageSelectionError(files) {
  return imageSelectionError(files, maxCardEntryBatchImages, maxCardEntryBatchBytes,
    "单次最多导入 20 张图片。", "单次导入图片总大小不能超过 100MB。");
}

function cardImageSelectionError(files) {
  return imageSelectionError(files, maxImagesPerCard, maxImagesPerCard * maxStoredImageBytes,
    "单张卡最多上传 " + maxImagesPerCard + " 张图片。", "卡牌图片总大小不能超过 75MB。");
}

module.exports = { maxRecognitionImageBytes, maxRecognitionImages, maxRecognitionRequestBytes,
  maxCardEntryBatchBytes, maxCardEntryBatchImages, maxBatchRequestBytes, batchImageSelectionError, maxImagesPerCard, maxStoredImageBytes, maxCardImageRequestBytes, cardImageSelectionError };
