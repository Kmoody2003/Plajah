import sys
from PIL import Image
d,out,*n=sys.argv[1:]
c=2;r=(len(n)+1)//2;W=Image.new('RGB',(2000,563*r))
for i,m in enumerate(n): W.paste(Image.open(f'{d}/{m}.jpg').resize((1000,563),3),((i%2)*1000,(i//2)*563))
W.save(f'{d}/{out}.jpg',quality=88)
