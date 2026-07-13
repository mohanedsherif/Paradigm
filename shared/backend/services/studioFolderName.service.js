import { buildSubmissionFolderPath, generateCategoryFolderName, generateEventFolderName } from './folderStructure.service.js';

export function generateSubmissionFolderName({ eventName, submissionDate, location, categoryFolderName }) {
  return `${generateEventFolderName({ eventName, submissionDate, location })}_${generateCategoryFolderName({ folderName: categoryFolderName })}`;
}

export function generateSubmissionDestination({ eventName, submissionDate, location, categoryFolderName, versionNumber }) {
  return buildSubmissionFolderPath({ eventName, submissionDate, location, versionNumber, category: { folderName: categoryFolderName } });
}
