import argparse
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument('--serial', default='62e1d64c')
parser.add_argument('--filter', default='')
args = parser.parse_args()
remote = '/sdcard/hghub-ui.xml'
subprocess.run(['adb', '-s', args.serial, 'shell', 'uiautomator', 'dump', remote], check=True, capture_output=True, text=True)
with tempfile.TemporaryDirectory(prefix='hghub-ui-') as directory:
    local = Path(directory) / 'ui.xml'
    subprocess.run(['adb', '-s', args.serial, 'pull', remote, str(local)], check=True, capture_output=True, text=True)
    root = ET.parse(local).getroot()
    for node in root.iter('node'):
        text = node.attrib.get('text', '')
        desc = node.attrib.get('content-desc', '')
        resource = node.attrib.get('resource-id', '')
        if args.filter and args.filter.lower() not in (text + ' ' + desc + ' ' + resource).lower():
            continue
        print(' | '.join([text, desc, resource, node.attrib.get('clickable', ''), node.attrib.get('bounds', '')]))
