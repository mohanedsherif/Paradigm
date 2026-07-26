import { buildSubmissionFolderPath, generateCategoryFolderName, generateEventFolderName } from './folderStructure.service.js';

export function generateSubmissionFolderName({ eventName, eventDate, location, categoryFolderName }) {
  return `${generateEventFolderName({ eventName, eventDate, location })}_${generateCategoryFolderName({ folderName: categoryFolderName })}`;
}

export function generateSubmissionDestination({ eventName, eventDate, location, categoryFolderName, versionNumber }) {
  return buildSubmissionFolderPath({ eventName, eventDate, location, versionNumber, category: { folderName: categoryFolderName } });
}
