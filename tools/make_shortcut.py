"""Build the 'Grab' Shortcut: Find Notes (name is 쇼핑, limit 1) -> Get Text -> URL Encode -> Text(url#l=…) -> Open URLs.
Writes grab-unsigned.shortcut; sign with: shortcuts sign --mode anyone -i grab-unsigned.shortcut -o grab.shortcut"""
import plistlib, uuid, sys
URL = sys.argv[1] if len(sys.argv) > 1 else 'https://jungdjh.github.io/shop/'
NOTE = sys.argv[2] if len(sys.argv) > 2 else '쇼핑'
u = lambda: str(uuid.uuid4()).upper()
def ref(uid, name):
    return {'Value': {'OutputUUID': uid, 'Type': 'ActionOutput', 'OutputName': name}, 'WFSerializationType': 'WFTextTokenAttachment'}
def tok(uid, name):  # a variable passed as a text token (what the Shortcuts editor writes for text fields)
    return {'Value': {'string': '\ufffc', 'attachmentsByRange': {'{0, 1}': {'OutputUUID': uid, 'Type': 'ActionOutput', 'OutputName': name}}}, 'WFSerializationType': 'WFTextTokenString'}
a1, a2, a3, a4, a5 = u(), u(), u(), u(), u()
prefix = URL + '#l='
actions = [
 {'WFWorkflowActionIdentifier': 'is.workflow.actions.filter.notes', 'WFWorkflowActionParameters': {
   'UUID': a1,
   'WFContentItemFilter': {'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False,
      'WFActionParameterFilterTemplates': [{'Operator': 4, 'Property': 'Name', 'Removable': True, 'Values': {'String': NOTE}}]},
      'WFSerializationType': 'WFContentPredicateTableTemplate'},
   'WFContentItemLimitEnabled': True, 'WFContentItemLimitNumber': 1.0}},
 {'WFWorkflowActionIdentifier': 'is.workflow.actions.detect.text', 'WFWorkflowActionParameters': {'UUID': a2, 'WFInput': ref(a1, 'Notes')}},
 {'WFWorkflowActionIdentifier': 'is.workflow.actions.urlencode', 'WFWorkflowActionParameters': {'UUID': a3, 'WFInput': tok(a2, 'Text')}},
 {'WFWorkflowActionIdentifier': 'is.workflow.actions.gettext', 'WFWorkflowActionParameters': {'UUID': a4, 'WFTextActionText': {'Value': {
    'string': prefix + '￼',
    'attachmentsByRange': {'{%d, 1}' % (len(prefix.encode('utf-16-le')) // 2): {'OutputUUID': a3, 'Type': 'ActionOutput', 'OutputName': 'URL Encoded Text'}}},
    'WFSerializationType': 'WFTextTokenString'}}},
 {'WFWorkflowActionIdentifier': 'is.workflow.actions.openurl', 'WFWorkflowActionParameters': {'UUID': a5, 'WFInput': tok(a4, 'Text')}},
]
wf = {'WFWorkflowActions': actions, 'WFWorkflowClientVersion': '2605.0.5', 'WFWorkflowMinimumClientVersion': 900,
      'WFWorkflowMinimumClientVersionString': '900', 'WFWorkflowHasShortcutInputVariables': False,
      'WFWorkflowIcon': {'WFWorkflowIconStartColor': 4282601983, 'WFWorkflowIconGlyphNumber': 61440},
      'WFWorkflowImportQuestions': [], 'WFWorkflowInputContentItemClasses': [], 'WFWorkflowOutputContentItemClasses': [],
      'WFWorkflowTypes': [], 'WFQuickActionSurfaces': [], 'WFWorkflowHasOutputFallback': False}
plistlib.dump(wf, open('grab-unsigned.shortcut', 'wb'), fmt=plistlib.FMT_BINARY)
print('built for', URL)
