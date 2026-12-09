import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Building2,
  Sliders,
  FileText,
  Save,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Download,
  CheckCircle2,
  FileCheck,
  Globe,
  Clipboard,
  AlertTriangle,
  Loader2,
  XCircle,
  Copy,
  Trash2,
  ExternalLink,
  Info,
  Check,
  RefreshCw,
  FolderGit2,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  HelpCircle,
  Clock,
  Layers,
  Link2,
  Pencil
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button } from '../components/common/Button';
import { CustomDropdown } from '../components/common/CustomDropdown';
import {
  createGuidelineExtraction,
  getGuidelineExtraction,
  cancelGuidelineExtraction,
  confirmGuidelineExtraction,
  getGuidelineExtractions,
  getGuidelineRuleSets,
  getGuidelineRuleSetVersions,
  activateGuidelineRuleSet,
  copyGuidelineRuleSet,
  createGuidelineRuleSet,
  patchGuidelineRuleSet,
  deleteGuidelineRuleSet,
  retryGuidelineExtraction,
  deleteGuidelineExtraction,
  linkProjectGuidelineRule,
  getJournalEffectiveGuidelines,
  browseJournals
} from '../lib/api';
import {
  GuidelineExtractionJob,
  GuidelineRuleSet,
  GuidelineExtractionDraft,
  GuidelineFieldProvenance,
  Project,
  Journal
} from '../types';

const FIELD_LABELS: Record<string, string> = {
  'general.maxWords': 'Word Count Max',
  'general.minWords': 'Word Count Min',
  'general.maxAbstractWords': 'Abstract Limit (words)',
  'general.maxTitleChars': 'Max Title Length (chars)',
  'general.keywords.min': 'Min Keywords',
  'general.keywords.max': 'Max Keywords',
  'general.keywordSeparator': 'Keyword Separator',
  'general.requiredSections': 'Required Sections',
  'general.requiredStatements': 'Required Declarations & Statements',
  'layout.maxPages': 'Max Page Count',
  'layout.columns': 'Column Layout',
  'layout.lineSpacing': 'Line Spacing',
  'layout.documentClass': 'LaTeX Document Class',
  'layout.fontFamily': 'Font Family',
  'layout.fontSizePt': 'Body Font Size (pt)',
  'layout.fontSizeTitlePt': 'Title Font Size (pt)',
  'layout.fontSizeFigureCaptionPt': 'Figure Caption Font Size (pt)',
  'layout.fontSizeTableCaptionPt': 'Table Caption Font Size (pt)',
  'layout.marginsCm.top': 'Top Margin (cm)',
  'layout.marginsCm.bottom': 'Bottom Margin (cm)',
  'layout.marginsCm.left': 'Left Margin (cm)',
  'layout.marginsCm.right': 'Right Margin (cm)',
  'citation.style': 'Referencing Style',
  'citation.numbered': 'Numbered Citations',
  'citation.maxReferences': 'Max Reference Count',
  'figures.minDpi': 'Minimum Figure Resolution (DPI)',
  'figures.maxFigures': 'Max Figure Count',
  'figures.maxTables': 'Max Table Count',
  'submission.reviewType': 'Peer Review Anonymity',
  'submission.coverLetterRequired': 'Cover Letter Mandatory',
  'submission.orcidRequired': 'ORCID iD Mandatory',
  'submission.highlightsRequired': 'Highlights Mandatory',
  'submission.highlightCount': 'Highlight Bullet Count',
  'submission.highlightLengthChars': 'Highlight Max Length (chars)',
  'additionalGuidelines': 'Additional Publishing Guidelines',
};

function pickInitialQuotePath(fieldsMap?: Record<string, GuidelineFieldProvenance> | null): string | null {
  if (!fieldsMap) return null;
  const entries = Object.entries(fieldsMap);
  if (entries.length === 0) return null;
  const needsReview = entries.find(([_, p]) => p?.confidence === 'low' && !p?.edited);
  if (needsReview) return needsReview[0];
  const withQuote = entries.find(([_, p]) => Boolean(p?.evidence));
  return withQuote ? withQuote[0] : entries[0][0];
}

// Safe URL and Date parser helpers to prevent UI render crashes on malformed data
function safeHostname(raw?: string | null): string {
  if (!raw) return 'Pasted text';
  try {
    return new URL(raw).hostname;
  } catch {
    return raw.length > 30 ? `${raw.slice(0, 30)}...` : raw;
  }
}

function safeFormatDate(raw?: string | null): string {
  if (!raw) return '';
  try {
    const d = new Date(raw);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString();
  } catch {
    return '';
  }
}

export const GuidelinesTemplatesPage: React.FC = () => {
  const { projects, activeProject, setActiveProjectId, journals, addActivity } = useApp();
  const [searchParams] = useSearchParams();

  // Primary page tabs
  const [activeTab, setActiveTab] = useState<'extract' | 'rulesets' | 'template'>('extract');

  // ==========================================
  // EXTRACTION WORKFLOW STATE
  // ==========================================
  const [extractionSubStep, setExtractionSubStep] = useState<'input' | 'processing' | 'review'>('input');
  const [inputMode, setInputMode] = useState<'catalog' | 'url' | 'text'>('catalog');
  const [catalogPublisherFilter, setCatalogPublisherFilter] = useState<string>('all');
  const [isLoadingCatalogRules, setIsLoadingCatalogRules] = useState<boolean>(false);
  const [loadedCatalogRuleSet, setLoadedCatalogRuleSet] = useState<GuidelineRuleSet | null>(null);
  const [guidelinesUrl, setGuidelinesUrl] = useState('');
  const [guidelinesText, setGuidelinesText] = useState('');
  const [selectedJournalId, setSelectedJournalId] = useState<string>('');
  const [selectedProjectId, setSelectedProjectId] = useState<string>(activeProject?.id || '');

  // Live Job Polling
  const [currentJob, setCurrentJob] = useState<GuidelineExtractionJob | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);
  const [isStartingJob, setIsStartingJob] = useState(false);
  const pollingRef = useRef<any>(null);

  // Review & Edit State
  const [reviewRules, setReviewRules] = useState<Record<string, any>>({});
  const [reviewFields, setReviewFields] = useState<Record<string, GuidelineFieldProvenance>>({});
  const [activeQuotePath, setActiveQuotePath] = useState<string | null>(null);
  const [reviewCategory, setReviewCategory] = useState<'documentStructure' | 'citations' | 'figuresAndTables' | 'submissionStyle'>('documentStructure');
  const [reviewedAllFlags, setReviewedAllFlags] = useState(false);
  const [ruleSetName, setRuleSetName] = useState('');
  const [isConfirming, setIsConfirming] = useState(false);
  const [reviewSuccessMsg, setReviewSuccessMsg] = useState<string | null>(null);
  const [editingRuleSetId, setEditingRuleSetId] = useState<string | null>(null);

  // Recent Extractions
  const [recentExtractions, setRecentExtractions] = useState<GuidelineExtractionJob[]>([]);
  const [isLoadingRecents, setIsLoadingRecents] = useState(false);

  // Database Catalog Journals
  const [catalogJournals, setCatalogJournals] = useState<Journal[]>([]);
  const [isLoadingJournals, setIsLoadingJournals] = useState(false);

  // ==========================================
  // RULE SETS LIBRARY STATE
  // ==========================================
  const [ruleSets, setRuleSets] = useState<GuidelineRuleSet[]>([]);
  const [isLoadingRuleSets, setIsLoadingRuleSets] = useState(false);
  const [ruleSetFilter, setRuleSetFilter] = useState<'all' | 'custom' | 'seed'>('all');
  const [selectedRuleSetForView, setSelectedRuleSetForView] = useState<GuidelineRuleSet | null>(null);
  const [versionHistory, setVersionHistory] = useState<GuidelineRuleSet[]>([]);
  const [linkingProjectId, setLinkingProjectId] = useState<string>('');
  const [linkingRuleSetId, setLinkingRuleSetId] = useState<string | null>(null);
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);

  // ==========================================
  // STEP 3 TEMPLATE SYNTHESIS STATE (PRESERVED)
  // ==========================================
  const [publisher, setPublisher] = useState('Meridian Science / Journal of Sustainable Systems');
  const [columnLayout, setColumnLayout] = useState('Double column');
  const [referencingStyle, setReferencingStyle] = useState('Vancouver');
  const [documentClass, setDocumentClass] = useState('sn-jnl (LaTeX2e)');

  // Clean polling timer on unmount
  useEffect(() => {
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  // Update selectedProjectId when activeProject changes
  useEffect(() => {
    if (activeProject && !selectedProjectId) {
      setSelectedProjectId(activeProject.id);
    }
  }, [activeProject]);

  // Load Recent Extractions & Rule Sets
  const loadRecentExtractions = async () => {
    setIsLoadingRecents(true);
    try {
      const res = await getGuidelineExtractions(1, 10);
      setRecentExtractions(Array.isArray(res) ? res : (res?.items || []));
    } catch (err) {
      console.error('Failed to load recent extractions:', err);
    } finally {
      setIsLoadingRecents(false);
    }
  };

  const loadRuleSets = async () => {
    setIsLoadingRuleSets(true);
    try {
      const res = await getGuidelineRuleSets({ pageSize: 100 });
      setRuleSets(Array.isArray(res) ? res : (res?.items || []));
    } catch (err) {
      console.error('Failed to load rule sets:', err);
    } finally {
      setIsLoadingRuleSets(false);
    }
  };

  const loadCatalogJournals = async () => {
    setIsLoadingJournals(true);
    try {
      const res = await browseJournals({ limit: 100, sortBy: 'title', sortOrder: 'asc' });
      if (res && Array.isArray(res.items) && res.items.length > 0) {
        setCatalogJournals(res.items);
      }
    } catch (err) {
      console.error('Failed to load catalog journals:', err);
    } finally {
      setIsLoadingJournals(false);
    }
  };

  useEffect(() => {
    loadRecentExtractions();
    loadRuleSets();
    loadCatalogJournals();
  }, []);

  // Pre-select journal if opened via deep link (/guidelines?journalId=...)
  useEffect(() => {
    const journalIdParam = searchParams.get('journalId');
    if (journalIdParam && journalIdParam.trim()) {
      setSelectedJournalId(journalIdParam.trim());
      setActiveTab('extract');
      setExtractionSubStep('input');
    }
  }, [searchParams]);

  // ==========================================
  // EXTRACTION INITIATION & POLLING
  // ==========================================
  const startPolling = (jobId: string) => {
    if (pollingRef.current) clearInterval(pollingRef.current);

    pollingRef.current = setInterval(async () => {
      try {
        const job = await getGuidelineExtraction(jobId);
        setCurrentJob(job);

        if (job.status === 'completed') {
          if (pollingRef.current) clearInterval(pollingRef.current);
          // Set up review state
          if (job.draft?.rules) {
            setReviewRules(JSON.parse(JSON.stringify(job.draft.rules)));
          }
          const nextFields = job.draft?.fields ? JSON.parse(JSON.stringify(job.draft.fields)) : {};
          setReviewFields(nextFields);
          setActiveQuotePath(pickInitialQuotePath(nextFields));
          setReviewedAllFlags(false);
          const journalObj = journals.find(j => j.id === job.journalId);
          const defaultName = journalObj ? `${journalObj.title} Guidelines` : (job.sourceUrl ? safeHostname(job.sourceUrl) : 'Extracted Guidelines');
          setEditingRuleSetId(null);
          setRuleSetName(defaultName);
          setExtractionSubStep('review');
          loadRecentExtractions();
          addActivity('Guideline extraction completed', defaultName, 'journal');
        } else if (job.status === 'failed') {
          if (pollingRef.current) clearInterval(pollingRef.current);
          setJobError(job.error?.message || 'Guideline extraction failed. Please verify the URL or text and try again.');
          setExtractionSubStep('input');
          loadRecentExtractions();
        }
      } catch (err: any) {
        console.error('Polling error:', err);
      }
    }, 1500);
  };

  const handleStartExtraction = async () => {
    setJobError(null);
    if (inputMode === 'url' && !guidelinesUrl.trim()) {
      setJobError('Please provide a valid publisher guidelines URL.');
      return;
    }
    if (inputMode === 'text' && !guidelinesText.trim()) {
      setJobError('Please paste guidelines text to extract.');
      return;
    }

    setIsStartingJob(true);
    try {
      const payload: any = {
        sourceType: inputMode,
        journalId: selectedJournalId || undefined,
        projectId: selectedProjectId || undefined,
      };

      if (inputMode === 'url') {
        payload.url = guidelinesUrl.trim();
      } else {
        payload.text = guidelinesText.trim();
      }

      const job = await createGuidelineExtraction(payload);
      setCurrentJob(job);
      setExtractionSubStep('processing');
      startPolling(job.id);
      loadRecentExtractions();
    } catch (err: any) {
      setJobError(err.message || 'Failed to initiate extraction job.');
    } finally {
      setIsStartingJob(false);
    }
  };

  const handleCancelJob = async () => {
    if (!currentJob) return;
    try {
      await cancelGuidelineExtraction(currentJob.id);
      if (pollingRef.current) clearInterval(pollingRef.current);
      setExtractionSubStep('input');
      loadRecentExtractions();
    } catch (err: any) {
      alert(`Could not cancel job: ${err.message}`);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      const job = await retryGuidelineExtraction(jobId);
      setCurrentJob(job);
      setExtractionSubStep('processing');
      startPolling(job.id);
      loadRecentExtractions();
    } catch (err: any) {
      alert(`Could not retry extraction: ${err.message}`);
    }
  };

  const resumeExtractionReview = (extraction: GuidelineExtractionJob) => {
    setEditingRuleSetId(null);
    setLoadedCatalogRuleSet(null);
    setCurrentJob(extraction);
    if (extraction.draft?.rules) {
      setReviewRules(JSON.parse(JSON.stringify(extraction.draft.rules)));
    }
    const nextFields = extraction.draft?.fields ? JSON.parse(JSON.stringify(extraction.draft.fields)) : {};
    setReviewFields(nextFields);
    setActiveQuotePath(pickInitialQuotePath(nextFields));
    setReviewedAllFlags(false);
    const journalObj = (catalogJournals.length > 0 ? catalogJournals : journals).find(j => j.id === extraction.journalId);
    const defaultName = journalObj ? `${journalObj.title} Rules` : 'Extracted Rules';
    setRuleSetName(defaultName);
    setExtractionSubStep('review');
    setActiveTab('extract');
  };

  const handleEditRuleSet = (ruleSet: GuidelineRuleSet) => {
    setCurrentJob(null);
    const isSeed = ruleSet.isSystem || ruleSet.origin === 'seed';
    if (isSeed) {
      setEditingRuleSetId(null);
      setLoadedCatalogRuleSet(ruleSet);
      setRuleSetName(`${ruleSet.name} (Custom)`);
    } else {
      setEditingRuleSetId(ruleSet.id);
      setLoadedCatalogRuleSet(null);
      setRuleSetName(ruleSet.name);
    }
    setReviewRules(JSON.parse(JSON.stringify(ruleSet.rules || { schemaVersion: 1 })));
    const savedProv = ruleSet.provenance ? JSON.parse(JSON.stringify(ruleSet.provenance)) : {};
    setReviewFields(savedProv);
    setActiveQuotePath(pickInitialQuotePath(savedProv));
    setReviewedAllFlags(false);
    setReviewCategory('documentStructure');
    setExtractionSubStep('review');
    setActiveTab('extract');
  };

  const syncTemplateStateFromRules = (journalTitle: string, rulesObj: Record<string, any>) => {
    if (journalTitle) setPublisher(journalTitle);
    const cols = rulesObj?.layout?.columns;
    if (cols === 'double') setColumnLayout('Double column');
    else if (cols === 'single') setColumnLayout('Single column');
    const cStyle = rulesObj?.citation?.style;
    if (cStyle) setReferencingStyle(cStyle);
    const dClass = rulesObj?.layout?.documentClass;
    if (dClass) setDocumentClass(dClass);
  };

  const handleLoadCatalogJournalGuidelines = async (journalIdToLoad?: string) => {
    const targetId = journalIdToLoad || selectedJournalId;
    setJobError(null);
    if (!targetId) {
      setJobError('Please select a journal from our 50-journal catalog first.');
      return;
    }

    setIsLoadingCatalogRules(true);
    try {
      const allJournals = catalogJournals.length > 0 ? catalogJournals : journals;
      const journalObj = allJournals.find((j) => String(j.id) === String(targetId));

      let foundRuleSet: GuidelineRuleSet | null = null;
      try {
        const eff = await getJournalEffectiveGuidelines(targetId);
        if (eff && eff.ruleSet) {
          foundRuleSet = eff.ruleSet;
        }
      } catch {
        // Fallback to local ruleSets list if endpoint fails
      }

      if (!foundRuleSet && Array.isArray(ruleSets)) {
        foundRuleSet =
          ruleSets.find((rs) => String(rs.journalId) === String(targetId)) ||
          (journalObj
            ? ruleSets.find(
                (rs) =>
                  rs.journalTitle?.toLowerCase() === journalObj.title.toLowerCase() ||
                  rs.name.toLowerCase().includes(journalObj.title.toLowerCase())
              )
            : null) ||
          null;
      }

      if (!foundRuleSet) {
        setJobError(
          'No pre-extracted rules found for this journal yet. You can switch to Publisher URL or Paste Guidelines Text to extract them now.'
        );
        return;
      }

      setCurrentJob(null);
      const isSeed = foundRuleSet.isSystem || foundRuleSet.origin === 'seed';
      if (isSeed) {
        setEditingRuleSetId(null);
        setLoadedCatalogRuleSet(foundRuleSet);
      } else {
        setEditingRuleSetId(foundRuleSet.id);
        setLoadedCatalogRuleSet(foundRuleSet);
      }

      const rulesCopy = JSON.parse(JSON.stringify(foundRuleSet.rules || { schemaVersion: 1 }));
      const savedProv = foundRuleSet.provenance ? JSON.parse(JSON.stringify(foundRuleSet.provenance)) : {};
      setReviewRules(rulesCopy);
      setReviewFields(savedProv);
      setActiveQuotePath(pickInitialQuotePath(savedProv));
      setReviewedAllFlags(false);
      setRuleSetName(foundRuleSet.name);
      setReviewCategory('documentStructure');
      syncTemplateStateFromRules(journalObj?.title || foundRuleSet.journalTitle || foundRuleSet.name, rulesCopy);
      setExtractionSubStep('review');
    } catch (err: any) {
      setJobError(err.message || 'Failed to load pre-extracted guidelines for the selected journal.');
    } finally {
      setIsLoadingCatalogRules(false);
    }
  };

  // ==========================================
  // REVIEW & EDIT HELPERS
  // ==========================================
  const updateRuleField = (category: string, field: string, val: any) => {
    const updated = { ...reviewRules };
    const catObj = { ...(updated[category] || {}) };
    if (val === null || val === undefined) {
      delete catObj[field];
    } else {
      catObj[field] = val;
    }
    updated[category] = catObj;
    setReviewRules(updated);

    const path = `${category}.${field}`;
    const prevEvidence = reviewFields[path]?.evidence;
    setReviewFields({
      ...reviewFields,
      [path]: {
        confidence: 'high',
        source: 'edited',
        evidence: prevEvidence && !prevEvidence.startsWith('Modified manually')
          ? `Modified manually during review (original note: "${prevEvidence}")`
          : (prevEvidence || 'Modified manually during review.'),
        edited: true
      }
    });
    setActiveQuotePath(path);
  };

  const updateNestedRuleField = (category: string, subCategory: string, field: string, val: any) => {
    const updated = { ...reviewRules };
    const catObj = { ...(updated[category] || {}) };
    const subObj = { ...(catObj[subCategory] || {}) };
    if (val === null || val === undefined) {
      delete subObj[field];
    } else {
      subObj[field] = val;
    }
    if (Object.keys(subObj).length === 0) {
      delete catObj[subCategory];
    } else {
      catObj[subCategory] = subObj;
    }
    updated[category] = catObj;
    setReviewRules(updated);

    const path = `${category}.${subCategory}.${field}`;
    const prevEvidence = reviewFields[path]?.evidence;
    setReviewFields({
      ...reviewFields,
      [path]: {
        confidence: 'high',
        source: 'edited',
        evidence: prevEvidence && !prevEvidence.startsWith('Modified manually')
          ? `Modified manually during review (original note: "${prevEvidence}")`
          : (prevEvidence || 'Modified manually during review.'),
        edited: true
      }
    });
    setActiveQuotePath(path);
  };

  const toggleRequiredStatement = (statement: string) => {
    const current: string[] = Array.isArray(reviewRules.general?.requiredStatements)
      ? reviewRules.general.requiredStatements
      : [];
    const exists = current.includes(statement);
    const next = exists ? current.filter((s) => s !== statement) : [...current, statement];
    updateRuleField('general', 'requiredStatements', next.length > 0 ? next : null);
  };

  // Find low confidence fields
  const lowConfidenceItems = Object.entries(reviewFields).filter(
    ([_, prov]) => prov.confidence === 'low' && !prov.edited
  );

  const handleConfirmAndSaveRules = async () => {
    if ((!currentJob && !editingRuleSetId && !loadedCatalogRuleSet) || !reviewRules) return;
    if (lowConfidenceItems.length > 0 && !reviewedAllFlags) {
      alert('Please check the confirmation box acknowledging you have reviewed flagged low-confidence fields.');
      return;
    }
    if (!ruleSetName.trim()) {
      alert('Please specify a name for this Rule Set.');
      return;
    }

    setIsConfirming(true);
    try {
      if (editingRuleSetId) {
        const updatedRuleSet = await patchGuidelineRuleSet(editingRuleSetId, {
          name: ruleSetName.trim(),
          rules: reviewRules,
        });
        if (selectedProjectId) {
          await linkProjectGuidelineRule(selectedProjectId, updatedRuleSet.id);
        }
        setReviewSuccessMsg(`Rule Set "${updatedRuleSet.name}" (v${updatedRuleSet.version}) updated successfully!`);
        addActivity('Guideline rule set updated', updatedRuleSet.name, 'journal');
        loadRuleSets();

        setTimeout(() => {
          setReviewSuccessMsg(null);
          setEditingRuleSetId(null);
          setLoadedCatalogRuleSet(null);
          setExtractionSubStep('input');
          setActiveTab('rulesets');
        }, 1200);
      } else if (loadedCatalogRuleSet) {
        const customName =
          ruleSetName.trim() === loadedCatalogRuleSet.name
            ? `${loadedCatalogRuleSet.name} (Custom)`
            : ruleSetName.trim();
        const createdRuleSet = await createGuidelineRuleSet({
          name: customName,
          rules: reviewRules,
          journalId: selectedJournalId || loadedCatalogRuleSet.journalId || undefined,
        });
        if (selectedProjectId) {
          await linkProjectGuidelineRule(selectedProjectId, createdRuleSet.id);
        }
        setReviewSuccessMsg(
          `Saved "${createdRuleSet.name}" to your library${selectedProjectId ? ' and linked to your project' : ''}!`
        );
        addActivity('Guideline rule set saved', createdRuleSet.name, 'journal');
        loadRuleSets();

        setTimeout(() => {
          setReviewSuccessMsg(null);
          setLoadedCatalogRuleSet(null);
          setExtractionSubStep('input');
          setActiveTab('rulesets');
        }, 1200);
      } else if (currentJob) {
        const createdRuleSet = await confirmGuidelineExtraction(currentJob.id, {
          name: ruleSetName.trim(),
          rules: reviewRules,
          journalId: selectedJournalId || undefined,
          projectId: selectedProjectId || undefined,
          acknowledgedFields: lowConfidenceItems.map(([path]) => path),
        });

        setReviewSuccessMsg(`Rule Set "${createdRuleSet.name}" saved successfully!`);
        addActivity('Guideline rule set created', createdRuleSet.name, 'journal');
        loadRuleSets();

        setTimeout(() => {
          setReviewSuccessMsg(null);
          setExtractionSubStep('input');
          setActiveTab('rulesets');
        }, 1500);
      }
    } catch (err: any) {
      alert(`Failed to save rule set: ${err.message}`);
    } finally {
      setIsConfirming(false);
    }
  };

  // ==========================================
  // RULE SETS LIBRARY ACTIONS
  // ==========================================
  const handleSelectRuleSetForDetails = async (ruleSet: GuidelineRuleSet) => {
    setSelectedRuleSetForView(ruleSet);
    try {
      const versions = await getGuidelineRuleSetVersions(ruleSet.id);
      setVersionHistory(versions.sort((a, b) => b.version - a.version));
    } catch (err) {
      console.error(err);
      setVersionHistory([ruleSet]);
    }
  };

  const handleDuplicateRuleSet = async (ruleSet: GuidelineRuleSet) => {
    try {
      const copy = await copyGuidelineRuleSet(ruleSet.id);
      setActionSuccessMsg(`Created copy: ${copy.name}`);
      loadRuleSets();
      setTimeout(() => setActionSuccessMsg(null), 3000);
    } catch (err: any) {
      alert(`Failed to duplicate: ${err.message}`);
    }
  };

  const handleDeleteRuleSet = async (ruleSet: GuidelineRuleSet) => {
    if (ruleSet.isSystem || ruleSet.origin === 'seed') {
      alert('Built-in seed rule sets cannot be deleted.');
      return;
    }
    if (!confirm(`Are you sure you want to delete "${ruleSet.name}"? This cannot be undone.`)) return;

    try {
      await deleteGuidelineRuleSet(ruleSet.id);
      if (selectedRuleSetForView?.id === ruleSet.id) {
        setSelectedRuleSetForView(null);
      }
      loadRuleSets();
    } catch (err: any) {
      alert(`Failed to delete: ${err.message}`);
    }
  };

  const handleActivateVersion = async (versionRuleSet: GuidelineRuleSet) => {
    try {
      const activated = await activateGuidelineRuleSet(versionRuleSet.id);
      setSelectedRuleSetForView(activated);
      setActionSuccessMsg(`Version ${activated.version} is now active!`);
      loadRuleSets();
      setTimeout(() => setActionSuccessMsg(null), 3000);
    } catch (err: any) {
      alert(`Failed to activate version: ${err.message}`);
    }
  };

  const handleLinkToProject = async (ruleSetId: string, projectId: string) => {
    if (!projectId) return;
    try {
      await linkProjectGuidelineRule(projectId, ruleSetId);
      setActionSuccessMsg('Rule set successfully linked to project!');
      setLinkingRuleSetId(null);
      loadRuleSets();
      setTimeout(() => setActionSuccessMsg(null), 3000);
    } catch (err: any) {
      alert(`Failed to link rule set: ${err.message}`);
    }
  };

  // ==========================================
  // STEP 3 TEMPLATE SYNTHESIS ACTIONS
  // ==========================================
  const handleDownloadTemplate = () => {
    addActivity('LaTeX template generated', `${referencingStyle} · ${columnLayout}`, 'conversion');
    const texContent = `% PublishAid Auto-Generated LaTeX Template
% Venue: ${publisher}
% Citation Style: ${referencingStyle}
% Layout: ${columnLayout}

\\documentclass[${columnLayout === 'Double column' ? 'twocolumn' : 'onecolumn'},10pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage{amsmath,amsfonts,amssymb}
\\usepackage{graphicx}
\\usepackage{cite}
\\usepackage[margin=20mm]{geometry}

\\title{Manuscript Title Here}
\\author{Author One$^{1}$, Author Two$^{2}$}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
Your structured abstract (under 250 words).
\\end{abstract}

\\section{Introduction}
Introduction section conforming to ${publisher} specifications.

\\section{Methods}
Methodological details and study framework.

\\section{Results}
Empirical findings and statistical metrics.

\\section{Discussion}
Contextual discussion and limitations.

\\section*{Declarations}
Funding, Conflict of Interest, and Data Availability.

\\bibliographystyle{unsrt}
\\bibliography{references}

\\end{document}
`;
    const blob = new Blob([texContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'publishaid_template_package.tex';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Helper for Option 1 source/verification badge (clickable to inspect source quote)
  const renderConfidenceBadge = (path: string) => {
    const prov = reviewFields[path];
    if (!prov) return null;

    const isSelected = activeQuotePath === path;
    const ringCls = isSelected ? 'ring-2 ring-[#0F766E]/40' : '';

    if (prov.edited) {
      return (
        <button
          type="button"
          onClick={() => setActiveQuotePath(path)}
          className={`inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 hover:bg-teal-100/70 px-1.5 py-0.5 rounded cursor-pointer transition ${ringCls}`}
          title="Click to inspect modification details"
        >
          <Check className="w-3 h-3" /> Edited
        </button>
      );
    }

    if (prov.source === 'publisher_default') {
      return (
        <button
          type="button"
          onClick={() => setActiveQuotePath(path)}
          className={`inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100/70 px-1.5 py-0.5 rounded cursor-pointer transition ${ringCls}`}
          title="Click to inspect publisher default rationale"
        >
          <FileText className="w-3 h-3" /> Publisher Default
        </button>
      );
    }

    if (prov.confidence === 'low') {
      return (
        <button
          type="button"
          onClick={() => setActiveQuotePath(path)}
          className={`inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-300 hover:bg-amber-100/70 px-1.5 py-0.5 rounded cursor-pointer transition ${ringCls}`}
          title="Click to inspect source quote"
        >
          <AlertTriangle className="w-3 h-3" /> Needs Review
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => setActiveQuotePath(path)}
        className={`inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100/70 px-1.5 py-0.5 rounded cursor-pointer transition ${ringCls}`}
        title="Click to inspect source quote"
      >
        <ShieldCheck className="w-3 h-3" /> Extracted
      </button>
    );
  };

  // Filtered rule sets list
  const filteredRuleSets = (Array.isArray(ruleSets) ? ruleSets : []).filter(rs => {
    if (!rs) return false;
    const isSeed = rs.isSystem || rs.origin === 'seed';
    if (ruleSetFilter === 'seed') return isSeed;
    if (ruleSetFilter === 'custom') return !isSeed;
    return true;
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Top Banner / Heading */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Building2 className="w-7 h-7 text-[#0F766E]" />
            Guidelines & Template Studio
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Extract publisher author instructions, customize machine-readable rule sets, and generate compliant LaTeX templates.
          </p>
        </div>

        {/* Primary Page Navigation Tabs */}
        <div className="flex items-center bg-slate-100 p-1 rounded-xl self-start sm:self-auto border border-slate-200">
          <button
            onClick={() => setActiveTab('extract')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
              activeTab === 'extract'
                ? 'bg-white text-slate-900 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#0F766E]" />
            Extract & Review
          </button>
          <button
            onClick={() => setActiveTab('rulesets')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
              activeTab === 'rulesets'
                ? 'bg-white text-slate-900 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-blue-600" />
            Rule Sets Library ({ruleSets.length})
          </button>
          <button
            onClick={() => setActiveTab('template')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 ${
              activeTab === 'template'
                ? 'bg-white text-slate-900 shadow-2xs font-bold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Download className="w-3.5 h-3.5 text-purple-600" />
            LaTeX Template Generator
          </button>
        </div>
      </div>

      {actionSuccessMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          {actionSuccessMsg}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: EXTRACT & REVIEW                                                   */}
      {/* ========================================================================= */}
      {activeTab === 'extract' && (
        <div className="space-y-6">
          {/* Progress / Step indicator inside Tab 1 */}
          <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-slate-200 shadow-2xs">
            <div className="flex items-center gap-3">
              <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                extractionSubStep === 'input' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-slate-500'
              }`}>
                1
              </span>
              <span className={`text-xs font-semibold ${extractionSubStep === 'input' ? 'text-slate-900 font-bold' : 'text-slate-500'}`}>
                Source Guidelines
              </span>
            </div>
            <div className="w-12 h-px bg-slate-200" />
            <div className="flex items-center gap-3">
              <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                extractionSubStep === 'processing' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-slate-500'
              }`}>
                2
              </span>
              <span className={`text-xs font-semibold ${extractionSubStep === 'processing' ? 'text-slate-900 font-bold' : 'text-slate-500'}`}>
                Extraction Engine
              </span>
            </div>
            <div className="w-12 h-px bg-slate-200" />
            <div className="flex items-center gap-3">
              <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                extractionSubStep === 'review' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-slate-500'
              }`}>
                3
              </span>
              <span className={`text-xs font-semibold ${extractionSubStep === 'review' ? 'text-slate-900 font-bold' : 'text-slate-500'}`}>
                Verify & Save Rules
              </span>
            </div>
          </div>

          {/* SUB-STEP 1: INPUT FORM */}
          {extractionSubStep === 'input' && (() => {
            const allAvailableJournals = catalogJournals.length > 0 ? catalogJournals : journals;
            const publisherCategories = ['all', 'IEEE', 'Elsevier', 'Springer', 'ACM', 'Wiley'];
            const filteredCatalogJournals = allAvailableJournals.filter((j) => {
              if (catalogPublisherFilter === 'all') return true;
              return (j.publisher || '').toLowerCase().includes(catalogPublisherFilter.toLowerCase());
            });
            const selectedCatalogJournal = allAvailableJournals.find((j) => String(j.id) === String(selectedJournalId));

            return (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Form card */}
                <div className="lg:col-span-2 bg-white rounded-2xl p-6 border border-slate-200 shadow-2xs space-y-5">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Select or Extract Journal Guidelines</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Pick from our 50 pre-extracted catalog journals for instant formatting rules, or extract from any publisher URL or pasted text.
                    </p>
                  </div>

                  {jobError && (
                    <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span>{jobError}</span>
                    </div>
                  )}

                  {/* Input Mode Toggle */}
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs font-bold text-slate-700">Source Mode:</span>
                    <div className="flex flex-wrap items-center bg-slate-100 p-1 rounded-lg border border-slate-200 gap-1">
                      <button
                        onClick={() => {
                          setInputMode('catalog');
                          setJobError(null);
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-all ${
                          inputMode === 'catalog' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600'
                        }`}
                      >
                        <Building2 className="w-3.5 h-3.5 text-[#0F766E]" />
                        Browse 50 Catalog Journals (Instant)
                      </button>
                      <button
                        onClick={() => {
                          setInputMode('url');
                          setJobError(null);
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-all ${
                          inputMode === 'url' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600'
                        }`}
                      >
                        <Globe className="w-3.5 h-3.5 text-[#0F766E]" />
                        Fetch via Publisher URL
                      </button>
                      <button
                        onClick={() => {
                          setInputMode('text');
                          setJobError(null);
                        }}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-all ${
                          inputMode === 'text' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600'
                        }`}
                      >
                        <Clipboard className="w-3.5 h-3.5 text-blue-600" />
                        Paste Guidelines Text
                      </button>
                    </div>
                  </div>

                  {/* Mode: Catalog (50 Pre-Extracted Journals) */}
                  {inputMode === 'catalog' && (
                    <div className="space-y-4">
                      {/* Quick Publisher Filter Pills */}
                      <div>
                        <span className="block text-[11px] font-semibold text-slate-500 mb-1.5">
                          Filter Catalog by Publisher:
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {publisherCategories.map((pub) => (
                            <button
                              key={pub}
                              type="button"
                              onClick={() => setCatalogPublisherFilter(pub)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all ${
                                catalogPublisherFilter === pub
                                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {pub === 'all' ? `All Publishers (${allAvailableJournals.length})` : pub}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Searchable Journal Selector */}
                      <div>
                        <CustomDropdown
                          label="Select Journal from Catalog (50 Pre-Extracted Venues)"
                          value={selectedJournalId}
                          onChange={(val) => {
                            setSelectedJournalId(val);
                            setJobError(null);
                          }}
                          placeholder="-- Search or Select a Journal by Title or Publisher --"
                          options={[
                            { value: '', label: '-- Search or Select a Journal by Title or Publisher --' },
                            ...filteredCatalogJournals.map((j) => ({
                              value: String(j.id),
                              label: `${j.title} (${j.publisher}${j.quartile ? ` · ${j.quartile}` : ''})`,
                            })),
                          ]}
                          searchable
                          size="md"
                        />
                      </div>

                      {/* Selected Journal Quick Preview Card */}
                      {selectedCatalogJournal && (
                        <div className="p-4 rounded-xl bg-teal-50/60 border border-teal-200/80 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="text-sm font-bold text-slate-900">{selectedCatalogJournal.title}</h4>
                                {selectedCatalogJournal.quartile && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                    {selectedCatalogJournal.quartile}
                                  </span>
                                )}
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-teal-100 text-teal-800 flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3" /> Pre-Extracted Guidelines Ready
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 mt-0.5">
                                {selectedCatalogJournal.publisher}
                                {selectedCatalogJournal.issn ? ` · ISSN ${selectedCatalogJournal.issn}` : ''}
                                {selectedCatalogJournal.subjectCategory ? ` · ${selectedCatalogJournal.subjectCategory}` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 text-[11px]">
                            <div className="bg-white/80 p-2 rounded-lg border border-teal-100">
                              <span className="text-slate-400 block text-[10px]">CiteScore</span>
                              <span className="font-bold text-slate-800">{selectedCatalogJournal.citeScore ?? 'N/A'}</span>
                            </div>
                            <div className="bg-white/80 p-2 rounded-lg border border-teal-100">
                              <span className="text-slate-400 block text-[10px]">Impact Factor</span>
                              <span className="font-bold text-slate-800">{selectedCatalogJournal.impactFactor ?? 'N/A'}</span>
                            </div>
                            <div className="bg-white/80 p-2 rounded-lg border border-teal-100">
                              <span className="text-slate-400 block text-[10px]">Review Speed</span>
                              <span className="font-bold text-slate-800">
                                {selectedCatalogJournal.reviewWeeks != null ? `${selectedCatalogJournal.reviewWeeks} wks` : 'N/A'}
                              </span>
                            </div>
                            <div className="bg-white/80 p-2 rounded-lg border border-teal-100">
                              <span className="text-slate-400 block text-[10px]">Acceptance Rate</span>
                              <span className="font-bold text-slate-800">
                                {selectedCatalogJournal.acceptanceRate != null ? `${selectedCatalogJournal.acceptanceRate}%` : 'N/A'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Link to Project Option */}
                      <div className="pt-2 border-t border-slate-100">
                        <CustomDropdown
                          label="Link Directly to Project (Optional)"
                          value={selectedProjectId}
                          onChange={(val) => setSelectedProjectId(val)}
                          placeholder="-- Do Not Link Immediately --"
                          options={[
                            { value: '', label: '-- Do Not Link Immediately --' },
                            ...projects.map((p) => ({ value: p.id, label: p.title })),
                          ]}
                          searchable={projects.length > 5}
                          size="md"
                        />
                      </div>

                      {/* Load Action & Fallback Helper */}
                      <div className="pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs text-slate-500">
                          Journal not in our 50-venue catalog?{' '}
                          <button
                            type="button"
                            onClick={() => setInputMode('url')}
                            className="text-[#0F766E] font-bold hover:underline"
                          >
                            Fetch via URL
                          </button>{' '}
                          or{' '}
                          <button
                            type="button"
                            onClick={() => setInputMode('text')}
                            className="text-[#0F766E] font-bold hover:underline"
                          >
                            Paste Guidelines
                          </button>
                        </div>
                        <Button
                          onClick={() => handleLoadCatalogJournalGuidelines()}
                          disabled={!selectedJournalId || isLoadingCatalogRules}
                          leftIcon={
                            isLoadingCatalogRules ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <FileCheck className="w-4 h-4" />
                            )
                          }
                        >
                          {isLoadingCatalogRules ? 'Loading Guidelines...' : 'Load Pre-Extracted Guidelines'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Mode: URL */}
                  {inputMode === 'url' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Guidelines Webpage URL <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <Globe className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="url"
                          placeholder="https://www.nature.com/nature/for-authors/formatting-guide"
                          value={guidelinesUrl}
                          onChange={(e) => setGuidelinesUrl(e.target.value)}
                          className="w-full pl-10 pr-3.5 h-[42px] rounded-xl border border-slate-200 text-xs sm:text-sm bg-white focus:border-[#0F766E] focus:ring-1 focus:ring-[#0F766E] outline-none"
                        />
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Safe extraction with SSRF security guard, anti-crawl filtering, and multi-chunk analysis.
                      </p>
                    </div>
                  )}

                  {/* Mode: Text */}
                  {inputMode === 'text' && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-semibold text-slate-700">
                          Guidelines Text <span className="text-rose-500">*</span>
                        </label>
                        <span className="text-[11px] text-slate-400">
                          {guidelinesText.length} / 100,000 characters
                        </span>
                      </div>
                      <textarea
                        rows={7}
                        placeholder="Paste author instructions, formatting limits, reference instructions, and submission requirements here..."
                        value={guidelinesText}
                        maxLength={100000}
                        onChange={(e) => setGuidelinesText(e.target.value)}
                        className="w-full p-3 rounded-xl border border-slate-200 text-xs font-mono bg-white focus:border-[#0F766E] focus:ring-1 focus:ring-[#0F766E] outline-none resize-none leading-relaxed"
                      />
                    </div>
                  )}

                  {/* Target Metadata Selectors & Submit Action for URL / Text extraction */}
                  {inputMode !== 'catalog' && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                        <div>
                          <CustomDropdown
                            label="Associated Journal (Optional)"
                            value={selectedJournalId}
                            onChange={(val) => setSelectedJournalId(val)}
                            placeholder="-- None (Standalone Rule Set) --"
                            options={[
                              { value: '', label: '-- None (Standalone Rule Set) --' },
                              ...allAvailableJournals.map((j) => ({
                                value: j.id,
                                label: `${j.title} ${j.publisher ? `(${j.publisher})` : ''}`,
                              })),
                            ]}
                            searchable={allAvailableJournals.length > 5}
                            size="md"
                          />
                        </div>

                        <div>
                          <CustomDropdown
                            label="Link Directly to Project (Optional)"
                            value={selectedProjectId}
                            onChange={(val) => setSelectedProjectId(val)}
                            placeholder="-- Do Not Link Immediately --"
                            options={[
                              { value: '', label: '-- Do Not Link Immediately --' },
                              ...projects.map((p) => ({ value: p.id, label: p.title })),
                            ]}
                            searchable={projects.length > 5}
                            size="md"
                          />
                        </div>
                      </div>

                      <div className="pt-3 flex items-center justify-between">
                        <div className="text-[11px] text-slate-400">
                          Daily Quota: 20 extractions · Concurrent: 2
                        </div>
                        <Button
                          onClick={handleStartExtraction}
                          disabled={isStartingJob}
                          leftIcon={isStartingJob ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                        >
                          {isStartingJob ? 'Initiating Extraction...' : 'Fetch & Parse Guidelines'}
                        </Button>
                      </div>
                    </>
                  )}
                </div>

                {/* Side Info & Recents */}
                <div className="space-y-4">
                  {/* Seed Rule Set Shortcut Banner */}
                  <div className="bg-gradient-to-br from-teal-50 to-emerald-50 border border-teal-200/80 rounded-2xl p-5">
                    <div className="flex items-center gap-2 text-teal-800 font-bold text-xs uppercase tracking-wider">
                      <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                      50 Pre-Extracted Journals Ready
                    </div>
                    <p className="text-xs text-teal-900 mt-2 leading-relaxed">
                      All 50 catalog journals across IEEE, Elsevier, Springer, ACM, Wiley, and OUP have pre-extracted document structure, citation, figure, and layout rules ready for instant use.
                    </p>
                    <button
                      onClick={() => {
                        setActiveTab('rulesets');
                        setRuleSetFilter('seed');
                      }}
                      className="mt-3 text-xs font-bold text-[#0F766E] hover:underline flex items-center gap-1"
                    >
                      Browse All 50+ Seed Rule Sets <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                {/* Recent Extractions */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      Recent Extractions
                    </h3>
                    <button
                      onClick={loadRecentExtractions}
                      disabled={isLoadingRecents}
                      className="text-slate-400 hover:text-slate-600"
                    >
                      <RefreshCw className={`w-3 h-3 ${isLoadingRecents ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {recentExtractions.length === 0 ? (
                    <p className="text-xs text-slate-400 py-2">No previous extractions yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {recentExtractions.slice(0, 5).map((ext) => (
                        <div
                          key={ext.id}
                          className="p-2.5 rounded-xl border border-slate-100 hover:border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs"
                        >
                          <div className="min-w-0 pr-2">
                            <div className="font-semibold text-slate-800 truncate">
                              {safeHostname(ext.sourceUrl)}
                            </div>
                            <div className="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                              <span>{safeFormatDate(ext.createdAt)}</span>
                              <span>•</span>
                              <span className={`font-semibold capitalize ${
                                ext.status === 'completed'
                                  ? 'text-emerald-600'
                                  : ext.status === 'failed'
                                  ? 'text-rose-600'
                                  : 'text-amber-600'
                              }`}>
                                {ext.status}
                              </span>
                              {ext.status === 'failed' && ext.error?.message && (
                                <span className="text-[10px] text-rose-500 truncate max-w-[120px]" title={ext.error.message}>
                                  ({ext.error.message})
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {ext.status === 'completed' && (
                              <button
                                onClick={() => resumeExtractionReview(ext)}
                                className="text-[11px] font-bold text-[#0F766E] bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2.5 py-1 rounded-lg"
                              >
                                Review
                              </button>
                            )}
                            {ext.status === 'failed' && (
                              <button
                                onClick={() => handleRetryJob(ext.id)}
                                className="text-[11px] font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 px-2.5 py-1 rounded-lg"
                              >
                                Retry
                              </button>
                            )}
                            {ext.status === 'running' && (
                              <span className="text-[10px] text-amber-600 flex items-center gap-1">
                                <Loader2 className="w-3 h-3 animate-spin" /> In progress
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
          })()}

          {/* SUB-STEP 2: PROCESSING / PROGRESS */}
          {extractionSubStep === 'processing' && currentJob && (
            <div className="bg-white rounded-2xl p-8 border border-slate-200 shadow-2xs max-w-2xl mx-auto text-center space-y-6">
              <div className="w-16 h-16 rounded-full bg-teal-50 border border-teal-200 flex items-center justify-center mx-auto text-[#0F766E]">
                <Loader2 className="w-8 h-8 animate-spin" />
              </div>

              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {currentJob.step === 'fetching' && 'Fetching guidelines webpage...'}
                  {currentJob.step === 'cleaning' && 'Sanitizing and chunking text...'}
                  {currentJob.step === 'extracting' && 'Extracting formatting rules with AI...'}
                  {currentJob.step === 'validating' && 'Grounding evidence and checking schema...'}
                  {currentJob.step === 'queued' && 'Queued for processing...'}
                  {!currentJob.step && 'Analyzing Guidelines...'}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  PublishAid is analyzing the instructions to extract layout, font, reference, and submission rules.
                </p>
              </div>

              {/* Stage Stepper */}
              <div className="flex items-center justify-between text-xs text-slate-500 px-4">
                <span className={currentJob.step === 'fetching' ? 'text-[#0F766E] font-bold' : ''}>1. Fetch</span>
                <span>•</span>
                <span className={currentJob.step === 'cleaning' ? 'text-[#0F766E] font-bold' : ''}>2. Clean</span>
                <span>•</span>
                <span className={currentJob.step === 'extracting' ? 'text-[#0F766E] font-bold' : ''}>3. Extract</span>
                <span>•</span>
                <span className={currentJob.step === 'validating' ? 'text-[#0F766E] font-bold' : ''}>4. Validate</span>
              </div>

              <div className="pt-4 border-t border-slate-100">
                <Button variant="secondary" onClick={handleCancelJob} leftIcon={<XCircle className="w-4 h-4" />}>
                  Cancel Extraction
                </Button>
              </div>
            </div>
          )}

          {/* SUB-STEP 3: REVIEW & EDIT EXTRACTED RULES */}
          {extractionSubStep === 'review' && reviewRules && (
            <div className="space-y-6">
              {/* Review Header Banner */}
              <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="text-xl font-bold text-slate-900">
                        {loadedCatalogRuleSet
                          ? 'Pre-Extracted Journal Guidelines'
                          : editingRuleSetId
                          ? 'Edit Custom Rule Set'
                          : 'Review & Confirm Extracted Rules'}
                      </h2>
                      {loadedCatalogRuleSet && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-teal-50 text-teal-700 border border-teal-200">
                          {loadedCatalogRuleSet.isSystem || loadedCatalogRuleSet.origin === 'seed'
                            ? 'Verified Catalog Seed'
                            : `Custom v${loadedCatalogRuleSet.version}`}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {loadedCatalogRuleSet
                        ? 'Inspect all pre-extracted rules across Document Structure, Citations, Figures & Tables, and Submission & Style. Link directly to your project, generate a LaTeX template, or customize and save your own copy.'
                        : editingRuleSetId
                        ? 'Modify formatting, citation, and submission requirements. Saving creates a new active version.'
                        : 'Verify extracted constraints against publisher grounding quotes. Correct any flagged fields before saving.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (editingRuleSetId && !loadedCatalogRuleSet) {
                          setEditingRuleSetId(null);
                          setExtractionSubStep('input');
                          setActiveTab('rulesets');
                        } else {
                          setLoadedCatalogRuleSet(null);
                          setEditingRuleSetId(null);
                          setExtractionSubStep('input');
                        }
                      }}
                      leftIcon={<ArrowLeft className="w-4 h-4" />}
                    >
                      Back
                    </Button>
                    {loadedCatalogRuleSet && selectedProjectId && (
                      <Button
                        variant="secondary"
                        onClick={() => handleLinkToProject(loadedCatalogRuleSet.id, selectedProjectId)}
                        leftIcon={<Link2 className="w-4 h-4 text-[#0F766E]" />}
                      >
                        Use for Project
                      </Button>
                    )}
                    {loadedCatalogRuleSet && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          syncTemplateStateFromRules(ruleSetName, reviewRules);
                          setActiveTab('template');
                        }}
                        leftIcon={<Download className="w-4 h-4 text-purple-600" />}
                      >
                        Generate Template
                      </Button>
                    )}
                    <Button
                      onClick={handleConfirmAndSaveRules}
                      disabled={isConfirming}
                      leftIcon={isConfirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    >
                      {isConfirming
                        ? 'Saving Rules...'
                        : editingRuleSetId
                        ? 'Save Changes (New Version)'
                        : loadedCatalogRuleSet
                        ? 'Save Custom Copy'
                        : 'Save as Rule Set'}
                    </Button>
                  </div>
                </div>

                {reviewSuccessMsg && (
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    {reviewSuccessMsg}
                  </div>
                )}

                {/* Needs Review Warning Guard (kept checkbox) */}
                {lowConfidenceItems.length > 0 && (
                  <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-2">
                    <div className="flex items-center gap-2 font-bold text-amber-800">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      Attention: {lowConfidenceItems.length} {lowConfidenceItems.length === 1 ? 'field' : 'fields'} marked Needs Review
                    </div>
                    <p className="text-amber-700 leading-relaxed">
                      Click any <strong>Needs Review</strong> badge below to inspect its source quote. Edit the value if needed, or check below to confirm as-is.
                    </p>
                    <label className="flex items-center gap-2 font-semibold text-slate-800 pt-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={reviewedAllFlags}
                        onChange={(e) => setReviewedAllFlags(e.target.checked)}
                        className="rounded border-amber-300 text-[#0F766E] focus:ring-[#0F766E]"
                      />
                      I have verified all flagged fields against publisher guidelines
                    </label>
                  </div>
                )}

                {/* Rule Set Metadata Name */}
                <div className="pt-2 border-t border-slate-100">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Rule Set Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={ruleSetName}
                    onChange={(e) => setRuleSetName(e.target.value)}
                    placeholder="e.g. Nature Author Guidelines (2026)"
                    className="w-full px-3.5 h-[38px] rounded-xl border border-slate-200 text-xs sm:text-sm bg-white focus:border-[#0F766E] outline-none"
                  />
                </div>

                {/* Option 1: Source Legend Bar + Click-to-Inspect Source Quote Bar */}
                {Object.keys(reviewFields).length > 0 && (() => {
                  const activeProv = activeQuotePath ? reviewFields[activeQuotePath] : null;
                  const activeLabel = activeQuotePath ? (FIELD_LABELS[activeQuotePath] || activeQuotePath) : null;
                  const quoteHeadingSuffix = activeProv?.edited
                    ? 'Modified by You'
                    : activeProv?.source === 'publisher_default'
                    ? 'Default Rationale'
                    : 'Source Quote';
                  const quoteBody = activeProv?.evidence
                    ? (activeProv.edited || activeProv.source === 'publisher_default'
                        ? activeProv.evidence
                        : `“${activeProv.evidence}”`)
                    : 'No source quote recorded for this field.';

                  return (
                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-500">Source Legend:</span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                          <ShieldCheck className="w-3 h-3" /> Extracted
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-300 px-2 py-0.5 rounded">
                          <AlertTriangle className="w-3 h-3" /> Needs Review
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
                          <FileText className="w-3 h-3" /> Publisher Default
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                          <Check className="w-3 h-3" /> Edited
                        </span>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-800">
                            {activeLabel ? `${activeLabel} — ${quoteHeadingSuffix}` : 'Source Quote Inspector'}
                          </span>
                          <span className="text-slate-400 text-[11px]">
                            (click any field badge below to inspect its quote)
                          </span>
                        </div>
                        <p className="italic text-slate-600 leading-relaxed">
                          {activeLabel ? quoteBody : 'Select any field badge below to view the supporting quote from the publisher guidelines.'}
                        </p>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Category Sub-Tabs */}
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                <button
                  onClick={() => setReviewCategory('documentStructure')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    reviewCategory === 'documentStructure'
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Document Structure
                </button>
                <button
                  onClick={() => setReviewCategory('citations')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    reviewCategory === 'citations'
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Citations & References
                </button>
                <button
                  onClick={() => setReviewCategory('figuresAndTables')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    reviewCategory === 'figuresAndTables'
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Figures & Tables
                </button>
                <button
                  onClick={() => setReviewCategory('submissionStyle')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    reviewCategory === 'submissionStyle'
                      ? 'bg-[#0F766E] text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  Submission & Style
                </button>
              </div>

              {/* Category Editors */}
              <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-2xs space-y-6">
                {/* 1. DOCUMENT STRUCTURE (general & layout) */}
                {reviewCategory === 'documentStructure' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                      {/* Word Count Max */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Word Count Max</label>
                          {renderConfidenceBadge('general.maxWords')}
                        </div>
                        <input
                          type="number"
                          value={reviewRules.general?.maxWords ?? ''}
                          onChange={(e) => updateRuleField('general', 'maxWords', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 8000"
                        />
                      </div>

                      {/* Abstract Limit */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Abstract Limit (words)</label>
                          {renderConfidenceBadge('general.maxAbstractWords')}
                        </div>
                        <input
                          type="number"
                          value={reviewRules.general?.maxAbstractWords ?? ''}
                          onChange={(e) => updateRuleField('general', 'maxAbstractWords', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 250"
                        />
                      </div>

                      {/* Max Pages */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Max Page Count</label>
                          {renderConfidenceBadge('layout.maxPages')}
                        </div>
                        <input
                          type="number"
                          value={reviewRules.layout?.maxPages ?? ''}
                          onChange={(e) => updateRuleField('layout', 'maxPages', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 12"
                        />
                      </div>

                      {/* Max Title Characters */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Max Title Length (chars)</label>
                          {renderConfidenceBadge('general.maxTitleChars')}
                        </div>
                        <input
                          type="number"
                          value={reviewRules.general?.maxTitleChars ?? ''}
                          onChange={(e) => updateRuleField('general', 'maxTitleChars', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 150"
                        />
                      </div>

                      {/* Max Keywords */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Max Keywords Count</label>
                          {renderConfidenceBadge('general.keywords.max')}
                        </div>
                        <input
                          type="number"
                          value={reviewRules.general?.keywords?.max ?? ''}
                          onChange={(e) => updateNestedRuleField('general', 'keywords', 'max', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 6"
                        />
                      </div>

                      {/* Keyword Separator */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Keyword Separator</label>
                          {renderConfidenceBadge('general.keywordSeparator')}
                        </div>
                        <CustomDropdown
                          value={reviewRules.general?.keywordSeparator ?? ''}
                          onChange={(val) => updateRuleField('general', 'keywordSeparator', val || null)}
                          options={[
                            { value: '', label: 'Unspecified' },
                            { value: 'comma', label: 'Comma (,)' },
                            { value: 'semicolon', label: 'Semicolon (;)' },
                            { value: 'bullet', label: 'Bullet (•)' },
                          ]}
                          size="sm"
                        />
                      </div>

                      {/* Column Layout */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Column Layout</label>
                          {renderConfidenceBadge('layout.columns')}
                        </div>
                        <CustomDropdown
                          value={reviewRules.layout?.columns ?? ''}
                          onChange={(val) => updateRuleField('layout', 'columns', val || null)}
                          options={[
                            { value: '', label: 'Unspecified' },
                            { value: 'single', label: 'Single Column' },
                            { value: 'double', label: 'Double Column' },
                            { value: 'either', label: 'Either (Single or Double)' },
                          ]}
                          size="sm"
                        />
                      </div>

                      {/* Line Spacing */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Line Spacing</label>
                          {renderConfidenceBadge('layout.lineSpacing')}
                        </div>
                        <CustomDropdown<string | number>
                          value={reviewRules.layout?.lineSpacing ?? ''}
                          onChange={(val) => updateRuleField('layout', 'lineSpacing', val ? Number(val) : null)}
                          options={[
                            { value: '', label: 'Unspecified' },
                            { value: 1, label: 'Single (1.0)' },
                            { value: 1.5, label: '1.5 Lines' },
                            { value: 2, label: 'Double (2.0)' },
                          ]}
                          size="sm"
                        />
                      </div>

                      {/* LaTeX Document Class */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">LaTeX Document Class</label>
                          {renderConfidenceBadge('layout.documentClass')}
                        </div>
                        <input
                          type="text"
                          list="document-class-options"
                          value={reviewRules.layout?.documentClass ?? ''}
                          onChange={(e) => updateRuleField('layout', 'documentClass', e.target.value || null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. IEEEtran.cls, sn-jnl.cls"
                        />
                        <datalist id="document-class-options">
                          <option value="IEEEtran.cls" />
                          <option value="article.cls" />
                          <option value="acmart.cls" />
                          <option value="elsarticle.cls" />
                          <option value="WileyNJDv5.cls" />
                          <option value="sn-jnl.cls" />
                        </datalist>
                      </div>

                      {/* Font Family */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Font Family</label>
                          {renderConfidenceBadge('layout.fontFamily')}
                        </div>
                        <input
                          type="text"
                          value={reviewRules.layout?.fontFamily ?? ''}
                          onChange={(e) => updateRuleField('layout', 'fontFamily', e.target.value || null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. Times New Roman"
                        />
                      </div>

                      {/* Font Size (Body) */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Body Font Size (pt)</label>
                          {renderConfidenceBadge('layout.fontSizePt')}
                        </div>
                        <input
                          type="number"
                          step="0.5"
                          value={reviewRules.layout?.fontSizePt ?? ''}
                          onChange={(e) => updateRuleField('layout', 'fontSizePt', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 10"
                        />
                      </div>

                      {/* Font Size (Title) */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Title Font Size (pt)</label>
                          {renderConfidenceBadge('layout.fontSizeTitlePt')}
                        </div>
                        <input
                          type="number"
                          step="0.5"
                          value={reviewRules.layout?.fontSizeTitlePt ?? ''}
                          onChange={(e) => updateRuleField('layout', 'fontSizeTitlePt', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 18"
                        />
                      </div>

                      {/* Font Size (Figure Caption) */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Figure Caption Size (pt)</label>
                          {renderConfidenceBadge('layout.fontSizeFigureCaptionPt')}
                        </div>
                        <input
                          type="number"
                          step="0.5"
                          value={reviewRules.layout?.fontSizeFigureCaptionPt ?? ''}
                          onChange={(e) => updateRuleField('layout', 'fontSizeFigureCaptionPt', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 9"
                        />
                      </div>

                      {/* Font Size (Table Caption) */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Table Caption Size (pt)</label>
                          {renderConfidenceBadge('layout.fontSizeTableCaptionPt')}
                        </div>
                        <input
                          type="number"
                          step="0.5"
                          value={reviewRules.layout?.fontSizeTableCaptionPt ?? ''}
                          onChange={(e) => updateRuleField('layout', 'fontSizeTableCaptionPt', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 9"
                        />
                      </div>
                    </div>

                    {/* Margins (cm) */}
                    <div className="pt-4 border-t border-slate-100">
                      <h4 className="text-xs font-bold text-slate-700 mb-3">Page Margins (cm)</h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                        {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                          <div key={side} className="space-y-1">
                            <div className="flex items-center justify-between">
                              <label className="text-xs font-semibold text-slate-600 capitalize">{side} Margin (cm)</label>
                              {renderConfidenceBadge(`layout.marginsCm.${side}`)}
                            </div>
                            <input
                              type="number"
                              step="0.1"
                              min="0.5"
                              max="6"
                              value={reviewRules.layout?.marginsCm?.[side] ?? ''}
                              onChange={(e) => updateNestedRuleField('layout', 'marginsCm', side, e.target.value ? Number(e.target.value) : null)}
                              className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                              placeholder="e.g. 2.54"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. CITATIONS & REFERENCES */}
                {reviewCategory === 'citations' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                    {/* Style */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">Citation Style</label>
                        {renderConfidenceBadge('citation.style')}
                      </div>
                      <CustomDropdown
                        value={reviewRules.citation?.style ?? ''}
                        onChange={(val) => updateRuleField('citation', 'style', val || null)}
                        options={[
                          { value: '', label: 'Unspecified' },
                          { value: 'Vancouver', label: 'Vancouver (Numbered)' },
                          { value: 'IEEE', label: 'IEEE' },
                          { value: 'APA', label: 'APA' },
                          { value: 'Harvard', label: 'Harvard (Author-Date)' },
                          { value: 'Nature', label: 'Nature' },
                          { value: 'Springer', label: 'Springer' },
                          { value: 'Elsevier', label: 'Elsevier' },
                          { value: 'ACM', label: 'ACM' },
                          { value: 'Chicago', label: 'Chicago' },
                          { value: 'MLA', label: 'MLA' },
                          { value: 'ACS', label: 'ACS' },
                          { value: 'AMA', label: 'AMA' },
                          { value: 'APS', label: 'APS' },
                          { value: 'AMS', label: 'AMS' },
                          { value: 'MPS', label: 'MPS' },
                          { value: 'WCMS', label: 'WCMS' },
                          { value: 'Basic', label: 'Basic' },
                          { value: 'AuthorYear', label: 'AuthorYear' },
                          { value: 'VancouverNumbered', label: 'VancouverNumbered' },
                          { value: 'VancouverAuthorYear', label: 'VancouverAuthorYear' },
                          { value: 'MathPhysNumbered', label: 'MathPhysNumbered' },
                          { value: 'MathPhysAuthorYear', label: 'MathPhysAuthorYear' },
                          { value: 'Other', label: 'Other' },
                        ]}
                        searchable
                        size="sm"
                      />
                    </div>

                    {/* Numbered Citations */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">Numbered Citations</label>
                        {renderConfidenceBadge('citation.numbered')}
                      </div>
                      <CustomDropdown
                        value={reviewRules.citation?.numbered === true ? 'true' : reviewRules.citation?.numbered === false ? 'false' : ''}
                        onChange={(val) => updateRuleField('citation', 'numbered', val === '' ? null : val === 'true')}
                        options={[
                          { value: '', label: 'Unspecified' },
                          { value: 'true', label: 'Yes (Numbered [1] / Superscript)' },
                          { value: 'false', label: 'No (Author-Year)' },
                        ]}
                        size="sm"
                      />
                    </div>

                    {/* Max References */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">Max References Limit</label>
                        {renderConfidenceBadge('citation.maxReferences')}
                      </div>
                      <input
                        type="number"
                        value={reviewRules.citation?.maxReferences ?? ''}
                        onChange={(e) => updateRuleField('citation', 'maxReferences', e.target.value ? Number(e.target.value) : null)}
                        className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                        placeholder="e.g. 50"
                      />
                    </div>
                  </div>
                )}

                {/* 3. FIGURES & TABLES */}
                {reviewCategory === 'figuresAndTables' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                    {/* Min DPI */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">Minimum DPI / Resolution</label>
                        {renderConfidenceBadge('figures.minDpi')}
                      </div>
                      <input
                        type="number"
                        value={reviewRules.figures?.minDpi ?? ''}
                        onChange={(e) => updateRuleField('figures', 'minDpi', e.target.value ? Number(e.target.value) : null)}
                        className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                        placeholder="e.g. 300"
                      />
                    </div>

                    {/* Max Figures */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">Max Figures</label>
                        {renderConfidenceBadge('figures.maxFigures')}
                      </div>
                      <input
                        type="number"
                        value={reviewRules.figures?.maxFigures ?? ''}
                        onChange={(e) => updateRuleField('figures', 'maxFigures', e.target.value ? Number(e.target.value) : null)}
                        className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                        placeholder="e.g. 6"
                      />
                    </div>

                    {/* Max Tables */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">Max Tables</label>
                        {renderConfidenceBadge('figures.maxTables')}
                      </div>
                      <input
                        type="number"
                        value={reviewRules.figures?.maxTables ?? ''}
                        onChange={(e) => updateRuleField('figures', 'maxTables', e.target.value ? Number(e.target.value) : null)}
                        className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                        placeholder="e.g. 4"
                      />
                    </div>
                  </div>
                )}

                {/* 4. SUBMISSION & STYLE */}
                {reviewCategory === 'submissionStyle' && (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                      {/* Review Type */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Peer Review Anonymity</label>
                          {renderConfidenceBadge('submission.reviewType')}
                        </div>
                        <CustomDropdown
                          value={reviewRules.submission?.reviewType ?? ''}
                          onChange={(val) => updateRuleField('submission', 'reviewType', val || null)}
                          options={[
                            { value: '', label: 'Unspecified' },
                            { value: 'single_blind', label: 'Single Blind (Authors known to reviewers)' },
                            { value: 'double_blind', label: 'Double Blind (Fully anonymized)' },
                            { value: 'open', label: 'Open Peer Review' },
                          ]}
                          size="sm"
                        />
                      </div>

                      {/* Cover Letter Required */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Cover Letter Mandatory</label>
                          {renderConfidenceBadge('submission.coverLetterRequired')}
                        </div>
                        <CustomDropdown
                          value={reviewRules.submission?.coverLetterRequired === true ? 'true' : reviewRules.submission?.coverLetterRequired === false ? 'false' : ''}
                          onChange={(val) => updateRuleField('submission', 'coverLetterRequired', val === '' ? null : val === 'true')}
                          options={[
                            { value: '', label: 'Unspecified' },
                            { value: 'true', label: 'Yes, Mandatory' },
                            { value: 'false', label: 'No, Optional' },
                          ]}
                          size="sm"
                        />
                      </div>

                      {/* ORCID Required */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">ORCID iD Mandatory</label>
                          {renderConfidenceBadge('submission.orcidRequired')}
                        </div>
                        <CustomDropdown
                          value={reviewRules.submission?.orcidRequired === true ? 'true' : reviewRules.submission?.orcidRequired === false ? 'false' : ''}
                          onChange={(val) => updateRuleField('submission', 'orcidRequired', val === '' ? null : val === 'true')}
                          options={[
                            { value: '', label: 'Unspecified' },
                            { value: 'true', label: 'Yes, Mandatory' },
                            { value: 'false', label: 'No, Optional' },
                          ]}
                          size="sm"
                        />
                      </div>

                      {/* Highlights Required */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Highlights Mandatory</label>
                          {renderConfidenceBadge('submission.highlightsRequired')}
                        </div>
                        <CustomDropdown
                          value={reviewRules.submission?.highlightsRequired === true ? 'true' : reviewRules.submission?.highlightsRequired === false ? 'false' : ''}
                          onChange={(val) => updateRuleField('submission', 'highlightsRequired', val === '' ? null : val === 'true')}
                          options={[
                            { value: '', label: 'Unspecified' },
                            { value: 'true', label: 'Yes, Mandatory' },
                            { value: 'false', label: 'No, Optional' },
                          ]}
                          size="sm"
                        />
                      </div>

                      {/* Highlight Count */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Highlight Bullet Count</label>
                          {renderConfidenceBadge('submission.highlightCount')}
                        </div>
                        <input
                          type="number"
                          value={reviewRules.submission?.highlightCount ?? ''}
                          onChange={(e) => updateRuleField('submission', 'highlightCount', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 5"
                        />
                      </div>

                      {/* Highlight Max Length */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-semibold text-slate-700">Highlight Max Length (chars)</label>
                          {renderConfidenceBadge('submission.highlightLengthChars')}
                        </div>
                        <input
                          type="number"
                          value={reviewRules.submission?.highlightLengthChars ?? ''}
                          onChange={(e) => updateRuleField('submission', 'highlightLengthChars', e.target.value ? Number(e.target.value) : null)}
                          className="w-full px-3 h-[36px] rounded-lg border border-slate-200 text-xs bg-white"
                          placeholder="e.g. 85"
                        />
                      </div>
                    </div>

                    {/* Required Declarations / Statements */}
                    <div className="pt-4 border-t border-slate-100">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-xs font-bold text-slate-700">Required Declarations & Policy Statements</h4>
                        {renderConfidenceBadge('general.requiredStatements')}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                        {[
                          { key: 'dataAvailability', label: 'Data Availability Statement' },
                          { key: 'funding', label: 'Funding Statement' },
                          { key: 'conflictOfInterest', label: 'Conflict of Interest' },
                          { key: 'ethics', label: 'Ethics Approval' },
                          { key: 'consentForPublication', label: 'Consent for Publication' },
                          { key: 'authorContributions', label: 'Author Contributions' },
                          { key: 'creditStatement', label: 'CRediT Statement' },
                          { key: 'generativeAI', label: 'Generative AI Disclosure' },
                          { key: 'acknowledgements', label: 'Acknowledgements' },
                        ].map((item) => {
                          const checked = Array.isArray(reviewRules.general?.requiredStatements)
                            && reviewRules.general.requiredStatements.includes(item.key);
                          return (
                            <label
                              key={item.key}
                              className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer text-xs text-slate-700"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRequiredStatement(item.key)}
                                className="rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                              />
                              <span>{item.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Additional Publishing Guidelines (extracted via new JSON field) */}
                    {Array.isArray(reviewRules.additionalGuidelines) && reviewRules.additionalGuidelines.length > 0 && (
                      <div className="pt-4 border-t border-slate-100 space-y-3">
                        <div className="flex items-center justify-between">
                          <div>
                            <h4 className="text-xs font-bold text-slate-700">Additional Publishing Guidelines</h4>
                            <p className="text-[11px] text-slate-500">
                              Extra formatting rules, mandatory inclusions, and conditional requirements extracted from the guidelines.
                            </p>
                          </div>
                          {renderConfidenceBadge('additionalGuidelines')}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {reviewRules.additionalGuidelines.map((item: any, idx: number) => {
                            const catLabel =
                              item.category === 'formatting'
                                ? 'Formatting'
                                : item.category === 'required_inclusion'
                                ? 'Required Inclusion'
                                : item.category === 'conditional_inclusion'
                                ? 'Conditional Inclusion'
                                : 'Policy / Other';
                            const catCls =
                              item.category === 'formatting'
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                : item.category === 'required_inclusion'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : item.category === 'conditional_inclusion'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200';
                            return (
                              <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5 text-xs">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${catCls}`}>
                                      {catLabel}
                                    </span>
                                    {item.articleType && (
                                      <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] text-slate-600 font-medium">
                                        {item.articleType}
                                      </span>
                                    )}
                                    <span className="font-bold text-slate-800">{item.title}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextList = reviewRules.additionalGuidelines.filter((_: any, i: number) => i !== idx);
                                      const updated = { ...reviewRules };
                                      if (nextList.length > 0) {
                                        updated.additionalGuidelines = nextList;
                                      } else {
                                        delete updated.additionalGuidelines;
                                      }
                                      setReviewRules(updated);
                                    }}
                                    className="text-slate-400 hover:text-rose-600 transition shrink-0"
                                    title="Remove this guideline"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <p className="text-slate-700 leading-relaxed">{item.requirement}</p>
                                {item.condition && (
                                  <p className="text-[11px] text-amber-800 font-medium">
                                    Condition: {item.condition}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: RULE SETS LIBRARY                                                 */}
      {/* ========================================================================= */}
      {activeTab === 'rulesets' && (
        <div className="space-y-6">
          {/* Header & Filter Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Guideline Rule Sets Library</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Machine-readable formatting rules. Built-in seed sets and your custom extractions.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200">
                <button
                  onClick={() => setRuleSetFilter('all')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold ${
                    ruleSetFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600'
                  }`}
                >
                  All ({ruleSets.length})
                </button>
                <button
                  onClick={() => setRuleSetFilter('custom')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold ${
                    ruleSetFilter === 'custom' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600'
                  }`}
                >
                  Custom
                </button>
                <button
                  onClick={() => setRuleSetFilter('seed')}
                  className={`px-3 py-1 rounded-md text-xs font-semibold ${
                    ruleSetFilter === 'seed' ? 'bg-white text-slate-900 shadow-2xs font-bold' : 'text-slate-600'
                  }`}
                >
                  Built-in Seeds
                </button>
              </div>

              <Button
                variant="secondary"
                size="sm"
                onClick={loadRuleSets}
                disabled={isLoadingRuleSets}
                leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${isLoadingRuleSets ? 'animate-spin' : ''}`} />}
              >
                Refresh
              </Button>
            </div>
          </div>

          {/* Grid of Rule Sets */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredRuleSets.map((rs) => {
              const gen = rs.rules?.general || rs.rules?.documentStructure;
              const lay = rs.rules?.layout || rs.rules?.documentStructure;
              const cite = rs.rules?.citation || rs.rules?.citations;
              const sub = rs.rules?.submission || rs.rules?.submissionStyle;
              const maxWordsVal = gen?.maxWords ?? gen?.wordCountMax;
              const colsVal = lay?.columns;
              const isSeed = rs.isSystem || rs.origin === 'seed';

              return (
                <div
                  key={rs.id}
                  className="bg-white rounded-2xl p-5 border border-slate-200 shadow-2xs hover:shadow-sm transition-all flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-sm text-slate-900 leading-snug">{rs.name}</h3>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                            v{rs.version}
                          </span>
                          {isSeed ? (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">
                              Built-in Seed
                            </span>
                          ) : (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                              Custom Rule Set
                            </span>
                          )}
                          {rs.isActive && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Active
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        {!isSeed && (
                          <button
                            title="Edit Rule Set"
                            onClick={() => handleEditRuleSet(rs)}
                            className="p-1.5 text-slate-400 hover:text-[#0F766E] hover:bg-teal-50 rounded-lg"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          title="Duplicate Rule Set"
                          onClick={() => handleDuplicateRuleSet(rs)}
                          className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {!isSeed && (
                          <button
                            title="Delete Rule Set"
                            onClick={() => handleDeleteRuleSet(rs)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Summary Highlights */}
                    <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                      <div>
                        <span className="text-slate-400 block text-[10px]">Max Words</span>
                        <span className="font-semibold text-slate-700">
                          {maxWordsVal ? `${Number(maxWordsVal).toLocaleString()} words` : 'Unspecified'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Layout</span>
                        <span className="font-semibold text-slate-700">
                          {colsVal === 2 || colsVal === 'double'
                            ? 'Double Column'
                            : colsVal === 1 || colsVal === 'single'
                            ? 'Single Column'
                            : colsVal === 'either'
                            ? 'Single / Double'
                            : 'Unspecified'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Citation Style</span>
                        <span className="font-semibold text-slate-700 capitalize">
                          {cite?.style || 'Unspecified'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Review Type</span>
                        <span className="font-semibold text-slate-700 capitalize">
                          {sub?.reviewType ? String(sub.reviewType).replace('_', ' ') : 'Unspecified'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="pt-4 mt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => handleSelectRuleSetForDetails(rs)}
                        className="text-xs font-bold text-slate-600 hover:text-slate-900"
                      >
                        Inspect Rules
                      </button>
                      {!isSeed && (
                        <button
                          onClick={() => handleEditRuleSet(rs)}
                          className="text-xs font-bold text-[#0F766E] hover:underline flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                      )}
                    </div>

                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<Link2 className="w-3 h-3 text-[#0F766E]" />}
                      onClick={() => {
                        setLinkingRuleSetId(rs.id);
                        if (activeProject) setLinkingProjectId(activeProject.id);
                      }}
                    >
                      Use for Project
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Modal / Dialog for Linking to Project */}
          {linkingRuleSetId && (
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
              <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="font-bold text-slate-900 text-sm">Link Rule Set to Project</h3>
                  <button onClick={() => setLinkingRuleSetId(null)} className="text-slate-400 hover:text-slate-600">
                    <XCircle className="w-5 h-5" />
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  Select which workspace manuscript project should enforce these guideline rules for validation and template generation:
                </p>

                <CustomDropdown
                  value={linkingProjectId}
                  onChange={(val) => setLinkingProjectId(val)}
                  placeholder="-- Choose Project --"
                  options={[
                    { value: '', label: '-- Choose Project --' },
                    ...projects.map((p) => ({ value: p.id, label: p.title })),
                  ]}
                  searchable={projects.length > 5}
                  size="md"
                />

                <div className="flex items-center justify-end gap-2 pt-2">
                  <Button variant="secondary" size="sm" onClick={() => setLinkingRuleSetId(null)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={!linkingProjectId}
                    onClick={() => handleLinkToProject(linkingRuleSetId, linkingProjectId)}
                  >
                    Confirm & Link
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Inspect Details Drawer / Modal */}
          {selectedRuleSetForView && (
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in">
              <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-xl border border-slate-200 space-y-5 max-h-[85vh] overflow-y-auto">
                <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-bold text-slate-900 text-base">{selectedRuleSetForView.name}</h3>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        v{selectedRuleSetForView.version}
                      </span>
                      {(selectedRuleSetForView.isSystem || selectedRuleSetForView.origin === 'seed') && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700">
                          Built-in Seed
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        Updated: {safeFormatDate(selectedRuleSetForView.updatedAt || selectedRuleSetForView.createdAt)}
                      </span>
                    </div>
                  </div>
                  <button onClick={() => setSelectedRuleSetForView(null)} className="text-slate-400 hover:text-slate-600">
                    <XCircle className="w-5 h-5" />
                  </button>
                </div>

                {/* Version History if multiple versions exist */}
                {versionHistory.length > 1 && (
                  <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 space-y-2">
                    <span className="text-xs font-bold text-slate-700 block">Version History</span>
                    <div className="flex items-center gap-2 flex-wrap">
                      {versionHistory.map((vh) => (
                        <div key={vh.id} className="flex items-center gap-1.5">
                          <button
                            onClick={() => setSelectedRuleSetForView(vh)}
                            className={`text-xs px-2.5 py-1 rounded-lg border font-semibold ${
                              vh.id === selectedRuleSetForView.id
                                ? 'bg-[#0F766E] text-white border-[#0F766E]'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            v{vh.version} {vh.isActive && '(Active)'}
                          </button>
                          {!vh.isActive && (
                            <button
                              onClick={() => handleActivateVersion(vh)}
                              className="text-[10px] text-teal-700 hover:underline font-bold"
                            >
                              Activate
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Formatted JSON / Spec View */}
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Rules Specification (v{selectedRuleSetForView.schemaVersion || 1})
                  </h4>
                  <pre className="p-4 bg-slate-900 text-teal-300 rounded-xl text-xs font-mono overflow-x-auto max-h-72">
                    {JSON.stringify(selectedRuleSetForView.rules, null, 2)}
                  </pre>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <Button variant="secondary" size="sm" onClick={() => setSelectedRuleSetForView(null)}>
                    Close
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: STEP 3 LATEX TEMPLATE GENERATOR (PRESERVED IN FULL)                */}
      {/* ========================================================================= */}
      {activeTab === 'template' && (
        <div className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/80 shadow-2xs space-y-6 animate-fade-in">
          <div>
            <h2 className="text-xl font-bold text-[#14283D]">Ready to generate template</h2>
            <p className="text-xs text-slate-500 mt-1">
              PublishAid compiles a custom LaTeX package tailored to the extracted guideline rules.
            </p>
          </div>

          {/* Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50/70 p-4 rounded-xl border border-slate-200/80 text-xs">
            <div>
              <span className="text-slate-400 block text-[11px]">Publisher & Venue</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{publisher}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px]">Layout & Style</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{columnLayout} · {referencingStyle}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px]">LaTeX Documentclass</span>
              <span className="font-semibold text-slate-800 mt-0.5 block">{documentClass}</span>
            </div>
          </div>

          {/* Quick Customization Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div>
              <CustomDropdown
                label="Column Layout"
                value={columnLayout}
                onChange={(val) => setColumnLayout(val)}
                options={[
                  { value: 'Double column', label: 'Double column' },
                  { value: 'Single column', label: 'Single column' },
                ]}
                size="sm"
              />
            </div>
            <div>
              <CustomDropdown
                label="Referencing Style"
                value={referencingStyle}
                onChange={(val) => setReferencingStyle(val)}
                options={[
                  { value: 'Vancouver', label: 'Vancouver (Numbered brackets [1])' },
                  { value: 'APA 7', label: 'APA 7th Edition (Author, Year)' },
                  { value: 'IEEE', label: 'IEEE Reference Style' },
                  { value: 'Harvard', label: 'Harvard Referencing' },
                ]}
                size="sm"
              />
            </div>
            <div>
              <CustomDropdown
                label="LaTeX Class"
                value={documentClass}
                onChange={(val) => setDocumentClass(val)}
                options={[
                  { value: 'sn-jnl (LaTeX2e)', label: 'sn-jnl (LaTeX2e)' },
                  { value: 'IEEEtran', label: 'IEEEtran' },
                  { value: 'elsarticle', label: 'elsarticle' },
                  { value: 'acmart', label: 'acmart' },
                ]}
                size="sm"
              />
            </div>
          </div>

          {/* Synthesis Showcase */}
          <div className="p-5 bg-[#CCFBF1]/30 border border-[#99F6E4] rounded-2xl flex items-center justify-between">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center">
                <FileCheck className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-[#14283D]">
                  publishaid_template_package.tex
                </h4>
                <p className="text-xs text-slate-500">
                  Standalone compilation archive with bibliography macros and preamble.
                </p>
              </div>
            </div>

            <Button
              onClick={handleDownloadTemplate}
              leftIcon={<Download className="w-4 h-4" />}
              className="shadow-sm"
            >
              Download Package
            </Button>
          </div>

          {/* Footer navigation */}
          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <Button
              variant="secondary"
              onClick={() => setActiveTab('rulesets')}
              leftIcon={<ArrowLeft className="w-4 h-4" />}
            >
              Back to Rule Sets
            </Button>
            <Button
              onClick={() => alert('Template preferences linked to your active manuscript workspace.')}
              leftIcon={<CheckCircle2 className="w-4 h-4" />}
            >
              Confirm & Apply to Workspace
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};
